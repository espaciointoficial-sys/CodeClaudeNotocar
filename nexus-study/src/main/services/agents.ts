// Agentes de línea de órdenes (Claude Code y Codex) ejecutados desde Nexus.
//
// Por qué así: Nexus no reimplementa a ningún agente. Ejecuta la misma herramienta que el usuario
// ya tiene instalada, en modo no interactivo, así que cada respuesta usa su cuenta, sus plugins,
// skills, servidores MCP, hooks y subagentes sin que Nexus tenga que leer ni copiar nada de eso.
//
// Seguridad:
//   · Se lanza el ejecutable con una lista de argumentos, sin shell: nada se interpreta como orden.
//   · El mensaje viaja por la entrada estándar, nunca por la línea de órdenes.
//   · Motor, modelo, esfuerzo y permisos salen de listas fijas; jamás se usan los modos que saltan
//     las confirmaciones (bypassPermissions, --dangerously-bypass-approvals-and-sandbox).
//   · La carpeta de trabajo la valida quien llama, contra las elegidas con el diálogo del sistema.
//   · Cancelar mata el árbol de procesos de ese PID, no procesos por nombre.
//
// Este módulo no importa Electron: así sus analizadores se pueden probar con node:test.
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import type {
  AgentCapabilities,
  AgentEffort,
  AgentEngine,
  AgentEngineInfo,
  AgentEvent,
  AgentPermission,
  AgentRequest,
} from '../../shared/types.ts';
import { ValidationError } from '../lib/util.ts';
import { findInstalledPath } from './assistants.ts';
import { createNdjsonParser } from './ollama.ts';

type WithoutRequestId<T> = T extends unknown ? Omit<T, 'requestId'> : never;
/** Un evento de AgentEvent antes de que el manejador IPC le añada su requestId. */
export type AgentStreamEvent = WithoutRequestId<AgentEvent>;

type Json = Record<string, unknown>;

function asObject(value: unknown): Json {
  return value !== null && typeof value === 'object' ? (value as Json) : {};
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ---- Dónde está cada agente ----

function localAppData(): string {
  return process.env.LOCALAPPDATA ?? join(os.homedir(), 'AppData', 'Local');
}

function claudeCandidates(): string[] {
  const home = os.homedir();
  // Solo el .exe: en Windows un .cmd no puede lanzarse sin shell, y Nexus nunca usa shell.
  return process.platform === 'win32'
    ? [join(home, '.local', 'bin', 'claude.exe')]
    : [join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'];
}

/** La app de escritorio de Codex guarda su CLI en una carpeta por versión: primero la más reciente. */
async function codexCandidates(): Promise<string[]> {
  if (process.platform !== 'win32') {
    return [join(os.homedir(), '.local', 'bin', 'codex'), '/usr/local/bin/codex', '/opt/homebrew/bin/codex'];
  }
  const base = join(localAppData(), 'OpenAI', 'Codex', 'bin');
  try {
    const entries = await fs.readdir(base, { withFileTypes: true });
    const dated = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => ({
          path: join(base, entry.name, 'codex.exe'),
          modified: (await fs.stat(join(base, entry.name))).mtimeMs,
        })),
    );
    return dated.sort((a, b) => b.modified - a.modified).map((item) => item.path);
  } catch {
    return [];
  }
}

/** Antigravity guarda su agente de línea de órdenes (agy) aparte del editor. */
function antigravityCandidates(): string[] {
  const home = os.homedir();
  return process.platform === 'win32'
    ? [join(localAppData(), 'agy', 'bin', 'agy.exe'), join(home, '.gemini', 'bin', 'agy.exe')]
    : [join(home, '.local', 'bin', 'agy'), join(home, '.gemini', 'bin', 'agy'), '/usr/local/bin/agy'];
}

export async function findAgentExecutable(engine: AgentEngine): Promise<string | null> {
  if (engine === 'claude') return findInstalledPath(claudeCandidates());
  if (engine === 'codex') return findInstalledPath(await codexCandidates());
  return findInstalledPath(antigravityCandidates());
}


/** «2.1.332 (Claude Code)» o «codex-cli 0.167.0-alpha.3» → el número de versión. */
export function parseVersion(output: string): string | null {
  return /\d+\.\d+[\w.-]*/.exec(output)?.[0] ?? null;
}

const versionCache = new Map<string, Promise<string | null>>();

function readVersion(executable: string): Promise<string | null> {
  let pending = versionCache.get(executable);
  if (!pending) {
    pending = new Promise((resolve) => {
      let output = '';
      const child = spawn(executable, ['--version'], { windowsHide: true, timeout: 10_000 });
      child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
      child.on('error', () => resolve(null));
      child.on('close', () => resolve(parseVersion(output)));
    });
    versionCache.set(executable, pending);
  }
  return pending;
}

const ENGINES: { id: AgentEngine; name: string; vendor: string; missing: string }[] = [
  { id: 'claude', name: 'Claude', vendor: 'Anthropic', missing: 'Instala Claude Code para conversar con Claude desde aquí.' },
  { id: 'codex', name: 'Codex', vendor: 'OpenAI', missing: 'Instala la app de Codex o su CLI para conversar con Codex desde aquí.' },
  { id: 'antigravity', name: 'Antigravity', vendor: 'Google', missing: 'Instala Antigravity (trae su agente agy) para conversar con él desde aquí.' },
];

export async function listAgentEngines(): Promise<AgentEngineInfo[]> {
  return Promise.all(
    ENGINES.map(async (engine) => {
      const executable = await findAgentExecutable(engine.id);
      return {
        id: engine.id,
        name: engine.name,
        vendor: engine.vendor,
        installed: executable !== null,
        version: executable ? await readVersion(executable) : null,
        canChat: executable !== null,
        note: executable ? null : engine.missing,
      };
    }),
  );
}

// ---- Validación ----

const EFFORTS = new Set<AgentEffort>(['low', 'medium', 'high', 'xhigh', 'max']);
const PERMISSIONS = new Set<AgentPermission>(['read', 'edit', 'auto']);
/** Alias que entiende Claude Code; vacío deja el de su configuración. */
const CLAUDE_MODELS = new Set(['', 'haiku', 'sonnet', 'opus', 'fable']);
/** Codex admite nombres de modelo libres, pero solo con caracteres de nombre de modelo. */
const CODEX_MODEL = /^[\w.:-]{0,64}$/;
const SESSION_ID = /^[\w-]{1,100}$/;
export const MAX_PROMPT_CHARS = 100_000;
export const MAX_SYSTEM_PROMPT_CHARS = 8_000;

/** Comprueba todo menos la carpeta, que solo el manejador IPC puede contrastar con las permitidas. */
export function validateAgentRequest(raw: unknown): AgentRequest {
  const { engine, prompt, folder, model, effort, permission, systemPrompt, resumeId } = asObject(raw);
  if (engine !== 'claude' && engine !== 'codex' && engine !== 'antigravity') {
    throw new ValidationError('Ese agente no está disponible.');
  }
  if (typeof prompt !== 'string' || prompt.trim() === '') throw new ValidationError('El mensaje está vacío.');
  if (prompt.length > MAX_PROMPT_CHARS) {
    throw new ValidationError(`El mensaje supera el máximo de ${MAX_PROMPT_CHARS.toLocaleString('es-ES')} caracteres.`);
  }
  if (typeof folder !== 'string' || folder === '') throw new ValidationError('Falta la carpeta de trabajo.');

  const request: AgentRequest = { engine, prompt, folder };
  if (model !== undefined && model !== '') {
    const valid = typeof model === 'string' && (engine === 'claude' ? CLAUDE_MODELS.has(model) : CODEX_MODEL.test(model));
    if (!valid) throw new ValidationError('Ese modelo no es válido para este agente.');
    request.model = model as string;
  }
  if (effort !== undefined) {
    if (typeof effort !== 'string' || !EFFORTS.has(effort as AgentEffort)) {
      throw new ValidationError('El nivel de esfuerzo no es válido.');
    }
    request.effort = effort as AgentEffort;
  }
  if (permission !== undefined) {
    if (typeof permission !== 'string' || !PERMISSIONS.has(permission as AgentPermission)) {
      throw new ValidationError('El nivel de permisos no es válido.');
    }
    request.permission = permission as AgentPermission;
  }
  if (systemPrompt !== undefined && systemPrompt !== '') {
    if (typeof systemPrompt !== 'string' || systemPrompt.length > MAX_SYSTEM_PROMPT_CHARS) {
      throw new ValidationError('Las instrucciones del modo de trabajo son demasiado largas.');
    }
    request.systemPrompt = systemPrompt;
  }
  if (resumeId !== undefined && resumeId !== '') {
    if (typeof resumeId !== 'string' || !SESSION_ID.test(resumeId)) {
      throw new ValidationError('La conversación que se quería continuar no es válida.');
    }
    request.resumeId = resumeId;
  }
  return request;
}

// ---- Argumentos ----

/** read nunca puede tocar nada; edit edita archivos pero no ejecuta órdenes; auto lo decide su clasificador. */
const CLAUDE_PERMISSION: Record<AgentPermission, string> = { read: 'plan', edit: 'acceptEdits', auto: 'auto' };
const CODEX_SANDBOX: Record<AgentPermission, string> = {
  read: 'read-only',
  edit: 'workspace-write',
  auto: 'workspace-write',
};
/** Codex no tiene «max»: su nivel más alto es xhigh. */
/** read va con --sandbox y sin --mode: su modo «plan» se pone a planificar en vez de responder (comprobado). */
const ANTIGRAVITY_MODE: Record<AgentPermission, string | null> = { read: null, edit: 'accept-edits', auto: 'auto' };
const CODEX_EFFORT: Record<AgentEffort, string> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' };

export function buildAgentArgs(request: AgentRequest): string[] {
  const permission = request.permission ?? 'read';
  if (request.engine === 'claude') {
    return [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      CLAUDE_PERMISSION[permission],
      ...(request.model ? ['--model', request.model] : []),
      ...(request.effort ? ['--effort', request.effort] : []),
      ...(request.systemPrompt ? ['--append-system-prompt', request.systemPrompt] : []),
      ...(request.resumeId ? ['--resume', request.resumeId] : []),
    ];
  }
  if (request.engine === 'antigravity') {
    return [
      // Con --input-format stream-json el mensaje llega por stdin como JSON; «-p -» no lee stdin (comprobado).
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '-p=',
      ...(ANTIGRAVITY_MODE[permission] ? ['--mode', ANTIGRAVITY_MODE[permission]] : ['--sandbox']),
      ...(request.model ? ['--model', request.model] : []),
      ...(request.effort ? ['--effort', request.effort] : []),
      ...(request.resumeId ? ['--conversation', request.resumeId] : []),
    ];
  }
  return [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '-s',
    CODEX_SANDBOX[permission],
    ...(request.model ? ['-m', request.model] : []),
    ...(request.effort ? ['-c', `model_reasoning_effort=${CODEX_EFFORT[request.effort]}`] : []),
    ...(request.resumeId ? ['resume', request.resumeId] : []),
    // «-» = el mensaje llega por la entrada estándar.
    '-',
  ];
}

/** Codex no tiene un parámetro para instrucciones extra: van delante del primer mensaje. */
export function agentInput(request: AgentRequest): string {
  if (request.engine === 'antigravity') {
    const content = request.systemPrompt && !request.resumeId ? `${request.systemPrompt}\n\n---\n\n${request.prompt}` : request.prompt;
    return `${JSON.stringify({ event: 'user', message: { role: 'user', content } })}\n`;
  }
  if (request.engine === 'codex' && request.systemPrompt && !request.resumeId) {
    return `${request.systemPrompt}\n\n---\n\n${request.prompt}`;
  }
  return request.prompt;
}

// ---- Lectura de eventos ----

const MAX_DETAIL_CHARS = 140;

/** Lo más útil de la entrada de una herramienta para enseñarlo en una línea. */
export function summarizeToolInput(input: unknown): string {
  const data = asObject(input);
  for (const key of ['file_path', 'path', 'command', 'command_line', 'pattern', 'url', 'query', 'skill', 'description', 'prompt']) {
    const value = asString(data[key]);
    if (value) {
      const line = value.replace(/\s+/g, ' ').trim();
      return line.length > MAX_DETAIL_CHARS ? `${line.slice(0, MAX_DETAIL_CHARS - 1)}…` : line;
    }
  }
  return '';
}

export interface ClaudeParseState {
  /** Ya se ha escrito texto: el siguiente mensaje del modelo se separa con una línea en blanco. */
  hasText: boolean;
  pendingBreak: boolean;
}

export function createClaudeState(): ClaudeParseState {
  return { hasText: false, pendingBreak: false };
}

/**
 * Traduce un objeto de «claude -p --output-format stream-json --include-partial-messages».
 * El texto llega por los eventos parciales (stream_event); el mensaje completo que viene después
 * solo se usa para las herramientas, o el texto aparecería dos veces.
 */
export function parseClaudeEvent(raw: unknown, state: ClaudeParseState): AgentStreamEvent[] {
  const item = asObject(raw);
  const type = item.type;

  if (type === 'system' && item.subtype === 'init') {
    const sessionId = asString(item.session_id);
    return sessionId ? [{ type: 'session', sessionId, model: asString(item.model) }] : [];
  }

  if (type === 'stream_event') {
    const event = asObject(item.event);
    if (event.type === 'message_start' && state.hasText) state.pendingBreak = true;
    const delta = asObject(event.delta);
    if (event.type === 'content_block_delta' && delta.type === 'text_delta') {
      const text = asString(delta.text);
      if (!text) return [];
      const out = state.pendingBreak ? `\n\n${text}` : text;
      state.pendingBreak = false;
      state.hasText = true;
      return [{ type: 'delta', text: out }];
    }
    return [];
  }

  if (type === 'assistant') {
    const content = asObject(item.message).content;
    if (!Array.isArray(content)) return [];
    return content
      .map(asObject)
      .filter((block) => block.type === 'tool_use')
      .map((block) => ({ type: 'tool' as const, name: asString(block.name) ?? 'Herramienta', detail: summarizeToolInput(block.input) }));
  }

  if (type === 'result') {
    const resultText = asString(item.result);
    if (item.is_error === true) {
      return [{ type: 'error', message: resultText ?? 'Claude no ha podido completar la respuesta.' }];
    }
    const usage = asObject(item.usage);
    return [
      {
        type: 'done',
        costUsd: asNumber(item.total_cost_usd),
        durationMs: asNumber(item.duration_ms),
        inputTokens: asNumber(usage.input_tokens),
        outputTokens: asNumber(usage.output_tokens),
        resultText,
      },
    ];
  }
  return [];
}

export interface CodexParseState {
  hasText: boolean;
}

/** Traduce un objeto de «codex exec --json». Codex entrega cada mensaje entero, no por partes. */
export function parseCodexEvent(raw: unknown, state: CodexParseState): AgentStreamEvent[] {
  const event = asObject(raw);
  switch (event.type) {
    case 'thread.started': {
      const sessionId = asString(event.thread_id);
      return sessionId ? [{ type: 'session', sessionId, model: null }] : [];
    }
    case 'item.started':
    case 'item.completed': {
      const item = asObject(event.item);
      const completed = event.type === 'item.completed';
      if (item.type === 'agent_message' && completed) {
        const text = asString(item.text);
        if (!text) return [];
        const out = state.hasText ? `\n\n${text}` : text;
        state.hasText = true;
        return [{ type: 'delta', text: out }];
      }
      // Las herramientas se anuncian al empezar, para que se vea qué está haciendo mientras tanto.
      if (!completed && item.type === 'command_execution') {
        return [{ type: 'tool', name: 'Orden', detail: summarizeToolInput({ command: item.command }) }];
      }
      if (!completed && item.type === 'mcp_tool_call') {
        return [{ type: 'tool', name: `${asString(item.server) ?? 'MCP'} · ${asString(item.tool) ?? ''}`, detail: '' }];
      }
      if (!completed && item.type === 'web_search') {
        return [{ type: 'tool', name: 'Búsqueda web', detail: summarizeToolInput({ query: item.query }) }];
      }
      if (completed && item.type === 'file_change') {
        const changes = Array.isArray(item.changes) ? item.changes.map((change) => asString(asObject(change).path)) : [];
        return [{ type: 'tool', name: 'Archivos', detail: changes.filter(Boolean).join(', ').slice(0, MAX_DETAIL_CHARS) }];
      }
      // Codex informa de avisos de configuración como «error»; no impiden responder.
      if (completed && item.type === 'error') {
        const text = asString(item.message);
        return text ? [{ type: 'notice', text }] : [];
      }
      return [];
    }
    case 'turn.completed': {
      const usage = asObject(event.usage);
      return [
        {
          type: 'done',
          costUsd: null,
          durationMs: null,
          inputTokens: asNumber(usage.input_tokens),
          outputTokens: asNumber(usage.output_tokens),
          resultText: null,
        },
      ];
    }
    case 'turn.failed':
      return [{ type: 'error', message: asString(asObject(event.error).message) ?? 'Codex no ha podido completar la respuesta.' }];
    case 'error':
      return [{ type: 'error', message: asString(event.message) ?? 'Codex ha devuelto un error.' }];
    default:
      return [];
  }
}

export interface AntigravityParseState {
  /** Paso de respuesta que se está escribiendo: al cambiar de paso se separa con una línea en blanco. */
  textStep: number | null;
}

/** Traduce un objeto de «agy -p --output-format stream-json» (el agente de Antigravity). */
export function parseAntigravityEvent(raw: unknown, state: AntigravityParseState): AgentStreamEvent[] {
  const item = asObject(raw);
  if (item.event === 'init') {
    const sessionId = asString(item.conversation_id);
    return sessionId ? [{ type: 'session', sessionId, model: null }] : [];
  }
  if (item.event === 'step_update') {
    const step = asObject(item.step_update);
    if (step.step_type === 'agent_response') {
      const text = asString(step.text_delta);
      if (!text) return [];
      const index = asNumber(step.step_index);
      const out = state.textStep !== null && index !== state.textStep ? `\n\n${text}` : text;
      state.textStep = index;
      return [{ type: 'delta', text: out }];
    }
    if (step.step_type === 'tool' && step.state === 'ACTIVE') {
      // agy nombra los parámetros en PascalCase («Path», «CommandLine»): se pasan a snake_case para resumirlos.
      const params = Object.fromEntries(
        Object.entries(asObject(asObject(step.tool_info).parameters)).map(([key, value]) => [
          key.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase(),
          value,
        ]),
      );
      return [{ type: 'tool', name: asString(step.tool_name) ?? 'Herramienta', detail: summarizeToolInput(params) }];
    }
    return [];
  }
  if (item.event === 'result') {
    const result = asObject(item.result);
    const response = asString(result.response);
    if (result.status !== 'SUCCESS') return [{ type: 'error', message: response ?? 'Antigravity no ha podido completar la respuesta.' }];
    const usage = asObject(result.usage);
    const seconds = asNumber(result.duration_seconds);
    return [
      {
        type: 'done',
        costUsd: null,
        durationMs: seconds === null ? null : Math.round(seconds * 1000),
        inputTokens: asNumber(usage.input_tokens),
        outputTokens: asNumber(usage.output_tokens),
        resultText: response,
      },
    ];
  }
  return [];
}

/** Lo que Claude declara tener cargado en su evento de inicio: plugins, skills, MCP, agentes. */
export function capabilitiesFromClaudeInit(raw: unknown): AgentCapabilities | null {
  const item = asObject(raw);
  if (item.type !== 'system' || item.subtype !== 'init') return null;
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
  const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asObject) : []);
  return {
    engine: 'claude',
    model: asString(item.model),
    version: asString(item.claude_code_version),
    plugins: objects(item.plugins)
      .filter((plugin) => asString(plugin.name))
      .map((plugin) => ({ name: plugin.name as string, version: asString(plugin.version), source: asString(plugin.source) })),
    skills: strings(item.skills),
    slashCommands: strings(item.slash_commands),
    mcpServers: objects(item.mcp_servers)
      .filter((server) => asString(server.name))
      .map((server) => ({ name: server.name as string, status: asString(server.status) ?? 'desconocido', source: asString(server.source) })),
    agents: strings(item.agents),
    toolsCount: Array.isArray(item.tools) ? item.tools.length : 0,
    updatedAt: new Date().toISOString(),
  };
}

// ---- Ejecución ----

export interface AgentRunCallbacks {
  signal: AbortSignal;
  onEvent: (event: AgentStreamEvent) => void;
  onCapabilities?: (capabilities: AgentCapabilities) => void;
}

/** Mata el proceso y todos sus hijos (servidores MCP, órdenes en curso), identificándolo por PID. */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => child.kill());
  } else {
    child.kill('SIGTERM');
  }
}

/** Las últimas líneas de stderr, sin códigos de color, para explicar un fallo. */
export function cleanStderr(stderr: string): string {
  const lines = stderr
    // eslint-disable-next-line no-control-regex -- el ESC es justo lo que se quiere quitar: códigos de color ANSI.
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(-3).join(' ').slice(0, 400);
}

/**
 * Ejecuta un mensaje y avisa de cada evento. Se resuelve cuando el proceso termina. Si se cancela,
 * lanza un AbortError; si el agente falla sin decir por qué, emite un error con su salida de error.
 */
export async function runAgent(executable: string, request: AgentRequest, callbacks: AgentRunCallbacks): Promise<void> {
  const { signal, onEvent, onCapabilities } = callbacks;
  if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');

  const startedAt = Date.now();
  const child = spawn(executable, buildAgentArgs(request), {
    cwd: request.folder,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const parser = createNdjsonParser();
  const claudeState = createClaudeState();
  const codexState: CodexParseState = { hasText: false };
  const antigravityState: AntigravityParseState = { textStep: null };
  let finished = false;
  let stderr = '';

  const handle = (raw: unknown): void => {
    if (request.engine === 'claude') {
      const capabilities = capabilitiesFromClaudeInit(raw);
      if (capabilities) onCapabilities?.(capabilities);
    }
    const events =
      request.engine === 'claude'
        ? parseClaudeEvent(raw, claudeState)
        : request.engine === 'codex'
          ? parseCodexEvent(raw, codexState)
          : parseAntigravityEvent(raw, antigravityState);
    for (const event of events) {
      if (event.type === 'done') {
        finished = true;
        onEvent({ ...event, durationMs: event.durationMs ?? Date.now() - startedAt });
      } else {
        if (event.type === 'error') finished = true;
        onEvent(event);
      }
    }
  };

  const abort = (): void => killTree(child);
  signal.addEventListener('abort', abort, { once: true });

  child.stdout.on('data', (chunk: Buffer) => parser.push(chunk).forEach(handle));
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-4000);
  });
  // Si el agente se cierra antes de leer, escribir fallaría con EPIPE: se ignora, el cierre lo explica.
  child.stdin.on('error', () => undefined);
  child.stdin.end(agentInput(request), 'utf8');

  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    parser.flush().forEach(handle);
    if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
    if (!finished) {
      const detail = cleanStderr(stderr);
      onEvent(
        code === 0
          ? { type: 'done', costUsd: null, durationMs: Date.now() - startedAt, inputTokens: null, outputTokens: null, resultText: null }
          : { type: 'error', message: detail ? `El agente ha terminado con un error: ${detail}` : `El agente ha terminado con un error (código ${code}).` },
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new ValidationError('No se encuentra el agente en este equipo. Puede que se haya desinstalado.');
    }
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
