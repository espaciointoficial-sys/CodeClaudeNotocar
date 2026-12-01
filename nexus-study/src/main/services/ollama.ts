// Modelos locales a través de Ollama.
//
// Privacidad: la dirección de Ollama es una constante de este archivo y apunta a 127.0.0.1. El
// renderer no puede cambiarla ni enviar una URL, así que las conversaciones nunca salen del equipo.
// Del renderer solo llega una petición de chat, que se valida aquí campo a campo y se reconstruye
// desde cero: ningún campo que no esté en la lista (format, keep_alive, images…) llega a Ollama.
//
// Coste: no hay temporizadores. Solo se habla con Ollama cuando la interfaz lo pide.
//
// Este módulo no importa Electron a propósito: así sus analizadores pueden probarse con node:test.
import type { ChatMessage, ChatRequest, ChatStats, KeepAlive, OllamaModel, OllamaRunningModel, OllamaStatus } from '../../shared/types.ts';
import { ValidationError } from '../lib/util.ts';

const OLLAMA_HOST = 'http://127.0.0.1:11434';
/** Las consultas de estado son locales y ligeras: si tardan más que esto, Ollama no está en marcha. */
const STATUS_TIMEOUT_MS = 2500;

const MAX_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 100_000;
const MAX_TOTAL_CHARS = 400_000;
const CHAT_ROLES = new Set(['system', 'user', 'assistant']);

const UNREACHABLE_MESSAGE = 'Ollama no responde. Comprueba que está instalado y en marcha.';

// ---- Lectura tolerante de las respuestas de Ollama ----
// Ollama es local, pero sus respuestas cambian entre versiones: un campo ausente se queda en null
// en lugar de romper la pantalla entera.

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

function nsToMs(value: number | null): number | null {
  return value === null ? null : Math.round(value / 1e6);
}

async function getJson(path: string): Promise<Json> {
  const response = await fetch(`${OLLAMA_HOST}${path}`, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return asObject(await response.json());
}

// ---- Estado ----

function toModel(raw: unknown): OllamaModel | null {
  const item = asObject(raw);
  const name = asString(item.name);
  if (!name) return null;
  const details = asObject(item.details);
  return {
    name,
    sizeBytes: asNumber(item.size) ?? 0,
    family: asString(details.family),
    parameterSize: asString(details.parameter_size),
    quantization: asString(details.quantization_level),
    contextLength: asNumber(details.context_length),
    capabilities: Array.isArray(item.capabilities)
      ? item.capabilities.filter((c): c is string => typeof c === 'string')
      : [],
    modifiedAt: asString(item.modified_at),
  };
}

function toRunningModel(raw: unknown): OllamaRunningModel | null {
  const item = asObject(raw);
  const name = asString(item.name);
  if (!name) return null;
  return {
    name,
    sizeBytes: asNumber(item.size) ?? 0,
    vramBytes: asNumber(item.size_vram) ?? 0,
    expiresAt: asString(item.expires_at),
  };
}

function listOf<T>(value: unknown, map: (raw: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(map).filter((item): item is T => item !== null) : [];
}

/** Versión, modelos instalados y modelos cargados. Nunca lanza: si Ollama no responde, reachable es false. */
export async function getOllamaStatus(): Promise<OllamaStatus> {
  try {
    const [version, tags, ps] = await Promise.all([getJson('/api/version'), getJson('/api/tags'), getJson('/api/ps')]);
    return {
      reachable: true,
      version: asString(version.version),
      models: listOf(tags.models, toModel),
      running: listOf(ps.models, toRunningModel),
    };
  } catch {
    return { reachable: false, version: null, models: [], running: [] };
  }
}

// ---- NDJSON ----

/**
 * Ollama responde en streaming con un objeto JSON por línea, pero los trozos que llegan por la red
 * no respetan las líneas ni los caracteres: un trozo puede acabar a mitad de una línea o a mitad de
 * una letra con tilde. Por eso el analizador recibe bytes, decodifica en modo stream y guarda la
 * línea incompleta hasta que llegue el resto.
 */
export function createNdjsonParser(): { push: (chunk: Uint8Array) => unknown[]; flush: () => unknown[] } {
  const decoder = new TextDecoder('utf-8');
  let pending = '';

  const parseLines = (lines: string[]): unknown[] =>
    lines.map((line) => line.trim()).filter((line) => line.length > 0).map((line) => JSON.parse(line) as unknown);

  return {
    push(chunk) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      return parseLines(lines);
    },
    flush() {
      const rest = pending + decoder.decode();
      pending = '';
      return parseLines([rest]);
    },
  };
}

// ---- Validación de la petición ----

/**
 * Comprueba una petición que llega del renderer y devuelve una copia limpia. El modelo debe ser uno
 * de los que Ollama tiene instalados; think solo se conserva si el modelo sabe razonar, porque si no
 * Ollama rechaza la petición entera.
 */
export function validateChatRequest(raw: unknown, models: OllamaModel[]): ChatRequest {
  if (raw === null || typeof raw !== 'object') throw new ValidationError('La petición al modelo no es válida.');
  const { model, messages, think, temperature, keepAlive } = raw as Json;

  const info = typeof model === 'string' ? models.find((m) => m.name === model) : undefined;
  if (!info) throw new ValidationError('Ese modelo no está instalado en Ollama. Actualiza la lista de modelos.');

  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ValidationError('La conversación está vacía.');
  }
  if (messages.length > MAX_MESSAGES) {
    throw new ValidationError(`La conversación es demasiado larga (máximo ${MAX_MESSAGES} mensajes). Empieza una nueva.`);
  }

  let totalChars = 0;
  const cleanMessages = messages.map((item): ChatMessage => {
    const { role, content } = asObject(item);
    if (typeof role !== 'string' || !CHAT_ROLES.has(role)) {
      throw new ValidationError('Un mensaje de la conversación tiene un rol no válido.');
    }
    if (typeof content !== 'string') throw new ValidationError('Un mensaje de la conversación no tiene texto.');
    if (content.length > MAX_MESSAGE_CHARS) {
      throw new ValidationError(`Un mensaje supera el máximo de ${MAX_MESSAGE_CHARS.toLocaleString('es-ES')} caracteres.`);
    }
    totalChars += content.length;
    return { role: role as ChatMessage['role'], content };
  });
  if (totalChars > MAX_TOTAL_CHARS) {
    throw new ValidationError(
      `La conversación supera el máximo de ${MAX_TOTAL_CHARS.toLocaleString('es-ES')} caracteres. Empieza una nueva.`,
    );
  }

  const request: ChatRequest = { model: info.name, messages: cleanMessages };

  if (think !== undefined) {
    if (typeof think !== 'boolean') throw new ValidationError('La opción de razonamiento no es válida.');
    if (info.capabilities.includes('thinking')) request.think = think;
  }
  if (temperature !== undefined) {
    if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
      throw new ValidationError('La temperatura debe ser un número entre 0 y 2.');
    }
    request.temperature = temperature;
  }
  if (keepAlive !== undefined) {
    if (typeof keepAlive !== 'string' || !(keepAlive in KEEP_ALIVE)) {
      throw new ValidationError('El tiempo en memoria del modelo no es válido.');
    }
    request.keepAlive = keepAlive as KeepAlive;
  }
  return request;
}

/** Cómo entiende Ollama cada opción: 0 libera al terminar y -1 lo deja cargado indefinidamente. */
export const KEEP_ALIVE: Record<KeepAlive, number | string> = { unload: 0, '5m': '5m', '30m': '30m', forever: -1 };

// ---- Chat en streaming ----

export interface ChatCallbacks {
  signal: AbortSignal;
  onDelta: (content: string, thinking: string) => void;
}

function ollamaErrorText(body: string): string | null {
  try {
    return asString(asObject(JSON.parse(body)).error);
  } catch {
    return null;
  }
}

/** Avisa del texto de un objeto del stream y lo devuelve si es el último (done: true). */
function takeChatObject(raw: unknown, onDelta: ChatCallbacks['onDelta']): Json | null {
  const item = asObject(raw);
  const error = asString(item.error);
  if (error) throw new ValidationError(`Ollama ha devuelto un error: ${error}`);
  const message = asObject(item.message);
  const content = typeof message.content === 'string' ? message.content : '';
  const thinking = typeof message.thinking === 'string' ? message.thinking : '';
  if (content || thinking) onDelta(content, thinking);
  return item.done === true ? item : null;
}

/**
 * Lee el cuerpo NDJSON de /api/chat, avisa de cada parte y devuelve las estadísticas del último
 * objeto. Está separado de streamChat para poder probarlo con un stream construido a mano, sin
 * abrir puertos ni hacer configurable la dirección de Ollama.
 */
export async function readChatStream(
  body: ReadableStream<Uint8Array>,
  onDelta: ChatCallbacks['onDelta'],
): Promise<ChatStats> {
  const parser = createNdjsonParser();
  const reader = body.getReader();
  let final: Json | null = null;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const item of parser.push(value)) final = takeChatObject(item, onDelta) ?? final;
    }
    for (const item of parser.flush()) final = takeChatObject(item, onDelta) ?? final;
  } catch (error) {
    // Cerrar el stream corta la conexión, y con ella la generación que Ollama tuviera en marcha.
    await reader.cancel().catch(() => undefined);
    throw error;
  }

  // Sin el objeto final, Ollama se ha cortado a mitad (se cerró, se quedó sin memoria…).
  if (!final) throw new ValidationError('Ollama ha cortado la respuesta antes de terminar.');
  const outputTokens = asNumber(final.eval_count);
  const evalNs = asNumber(final.eval_duration);
  return {
    promptTokens: asNumber(final.prompt_eval_count),
    outputTokens,
    totalMs: nsToMs(asNumber(final.total_duration)),
    loadMs: nsToMs(asNumber(final.load_duration)),
    tokensPerSecond: outputTokens !== null && evalNs ? outputTokens / (evalNs / 1e9) : null,
  };
}

/**
 * Pide una respuesta en streaming. La petición debe venir ya validada. Al cancelar con signal lanza
 * el error de aborto de fetch; quien llama distingue la cancelación mirando signal.aborted.
 */
export async function streamChat(request: ChatRequest, { signal, onDelta }: ChatCallbacks): Promise<ChatStats> {
  // temperature va dentro de options: en la raíz del cuerpo Ollama la ignora sin avisar.
  const body = {
    model: request.model,
    messages: request.messages,
    stream: true,
    ...(request.think !== undefined && { think: request.think }),
    ...(request.temperature !== undefined && { options: { temperature: request.temperature } }),
    ...(request.keepAlive !== undefined && { keep_alive: KEEP_ALIVE[request.keepAlive] }),
  };

  let response: Response;
  try {
    response = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ValidationError(UNREACHABLE_MESSAGE);
  }

  if (!response.ok || !response.body) {
    const detail = ollamaErrorText(await response.text().catch(() => ''));
    if (response.status === 404) throw new ValidationError('Ollama no encuentra ese modelo. Puede que se haya borrado.');
    throw new ValidationError(
      detail ? `Ollama ha devuelto un error: ${detail}` : `Ollama ha devuelto un error (${response.status}).`,
    );
  }

  return readChatStream(response.body, onDelta);
}

// ---- Descarga de memoria ----

/** Saca un modelo de la memoria ya, sin esperar a que caduque su keep_alive. */
export async function unloadModel(name: unknown): Promise<void> {
  const status = await getOllamaStatus();
  if (!status.reachable) throw new ValidationError(UNREACHABLE_MESSAGE);
  if (typeof name !== 'string' || !status.models.some((m) => m.name === name)) {
    throw new ValidationError('Ese modelo no está instalado en Ollama.');
  }
  let response: Response;
  try {
    // Sin prompt y con keep_alive 0, Ollama descarga el modelo sin cargarlo antes si no lo estaba.
    response = await fetch(`${OLLAMA_HOST}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: name, keep_alive: 0, stream: false }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ValidationError(UNREACHABLE_MESSAGE);
  }
  if (!response.ok) {
    const detail = ollamaErrorText(await response.text().catch(() => ''));
    throw new ValidationError(`No se ha podido liberar el modelo${detail ? `: ${detail}` : '.'}`);
  }
}
