import assert from 'node:assert/strict';
import test from 'node:test';
import {
  agentInput,
  buildAgentArgs,
  capabilitiesFromClaudeInit,
  cleanStderr,
  createClaudeState,
  parseClaudeEvent,
  parseAntigravityEvent,
  parseCodexEvent,
  parseVersion,
  validateAgentRequest,
} from './agents.ts';
import { validateChatRequest } from './ollama.ts';

const BASE = { engine: 'claude', prompt: 'hola', folder: 'C:\\proyecto' };

// ---- Validación ----

test('acepta una petición válida y conserva solo lo permitido', () => {
  const request = validateAgentRequest({ ...BASE, model: 'sonnet', effort: 'high', permission: 'edit', resumeId: 'abc-123' });
  assert.deepEqual(request, { ...BASE, model: 'sonnet', effort: 'high', permission: 'edit', resumeId: 'abc-123' });
});

test('rechaza motores, modelos, esfuerzos, permisos y sesiones fuera de las listas', () => {
  assert.throws(() => validateAgentRequest({ ...BASE, engine: 'gemini' }));
  assert.throws(() => validateAgentRequest({ ...BASE, model: 'gpt; rm -rf /' }));
  assert.throws(() => validateAgentRequest({ ...BASE, effort: 'ultra' }));
  assert.throws(() => validateAgentRequest({ ...BASE, permission: 'bypassPermissions' }));
  assert.throws(() => validateAgentRequest({ ...BASE, resumeId: '../../etc' }));
  assert.throws(() => validateAgentRequest({ ...BASE, prompt: '   ' }));
  assert.throws(() => validateAgentRequest({ ...BASE, folder: '' }));
});

// ---- Argumentos ----

test('Claude: por defecto solo lectura, y nunca un modo que salte las confirmaciones', () => {
  const args = buildAgentArgs(validateAgentRequest(BASE));
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'plan');
  for (const permission of ['read', 'edit', 'auto']) {
    const all = buildAgentArgs(validateAgentRequest({ ...BASE, permission })).join(' ');
    assert.doesNotMatch(all, /bypass|dangerously/);
  }
  // El mensaje no va en la línea de órdenes: llega por la entrada estándar.
  assert.ok(!args.includes('hola'));
});

test('Claude: continúa la sesión y añade las instrucciones del modo de trabajo', () => {
  const args = buildAgentArgs(validateAgentRequest({ ...BASE, resumeId: 's1', systemPrompt: 'Sé breve' }));
  assert.equal(args[args.indexOf('--resume') + 1], 's1');
  assert.equal(args[args.indexOf('--append-system-prompt') + 1], 'Sé breve');
});

test('Codex: arena de solo lectura por defecto, esfuerzo max convertido y mensaje por stdin', () => {
  const args = buildAgentArgs(validateAgentRequest({ ...BASE, engine: 'codex', effort: 'max' }));
  assert.equal(args[args.indexOf('-s') + 1], 'read-only');
  assert.ok(args.includes('model_reasoning_effort=xhigh'));
  assert.equal(args.at(-1), '-');
  const resumed = buildAgentArgs(validateAgentRequest({ ...BASE, engine: 'codex', resumeId: 't1' }));
  assert.deepEqual(resumed.slice(-3), ['resume', 't1', '-']);
});

test('Codex: las instrucciones extra solo van delante del primer mensaje', () => {
  const first = validateAgentRequest({ ...BASE, engine: 'codex', systemPrompt: 'Modo estudio' });
  assert.match(agentInput(first), /^Modo estudio[\s\S]*hola$/);
  const later = validateAgentRequest({ ...BASE, engine: 'codex', systemPrompt: 'Modo estudio', resumeId: 't1' });
  assert.equal(agentInput(later), 'hola');
});

// ---- Eventos de Claude ----

const delta = (text: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });

test('Claude: sesión, texto por partes separado entre mensajes, herramientas y final', () => {
  const state = createClaudeState();
  const events = [
    { type: 'system', subtype: 'init', session_id: 's1', model: 'claude-haiku' },
    delta('Hola'),
    delta(' mundo'),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Hola mundo' }, { type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } }] } },
    { type: 'stream_event', event: { type: 'message_start' } },
    delta('Listo'),
    { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.3, duration_ms: 1200, result: 'Hola mundo\n\nListo', usage: { input_tokens: 10, output_tokens: 5 } },
  ].flatMap((raw) => parseClaudeEvent(raw, state));

  assert.deepEqual(events[0], { type: 'session', sessionId: 's1', model: 'claude-haiku' });
  const text = events.filter((event) => event.type === 'delta').map((event) => (event.type === 'delta' ? event.text : '')).join('');
  // El mensaje completo no repite el texto que ya llegó por partes.
  assert.equal(text, 'Hola mundo\n\nListo');
  assert.deepEqual(events.find((event) => event.type === 'tool'), { type: 'tool', name: 'Read', detail: 'a.ts' });
  assert.deepEqual(events.at(-1), { type: 'done', costUsd: 0.3, durationMs: 1200, inputTokens: 10, outputTokens: 5, resultText: 'Hola mundo\n\nListo' });
});

test('Claude: un resultado con error se convierte en error', () => {
  const [event] = parseClaudeEvent({ type: 'result', is_error: true, result: 'Límite alcanzado' }, createClaudeState());
  assert.deepEqual(event, { type: 'error', message: 'Límite alcanzado' });
});

test('Claude: lee plugins, skills, MCP y agentes del evento de inicio', () => {
  const capabilities = capabilitiesFromClaudeInit({
    type: 'system',
    subtype: 'init',
    model: 'claude-haiku',
    claude_code_version: '2.1.332',
    plugins: [{ name: 'ecc', version: '2.2.3', source: 'ecc@ecc' }, { bogus: true }],
    skills: ['graphify', 7],
    slash_commands: ['help'],
    mcp_servers: [{ name: 'blender', status: 'connected', source: 'user' }],
    agents: ['claude'],
    tools: [1, 2, 3],
  });
  assert.equal(capabilities?.plugins.length, 1);
  assert.deepEqual(capabilities?.skills, ['graphify']);
  assert.equal(capabilities?.mcpServers[0]?.status, 'connected');
  assert.equal(capabilities?.toolsCount, 3);
  assert.equal(capabilitiesFromClaudeInit({ type: 'assistant' }), null);
});

// ---- Eventos de Codex ----

test('Codex: hilo, mensajes separados, órdenes, avisos y final', () => {
  const state = { hasText: false };
  const events = [
    { type: 'thread.started', thread_id: 't1' },
    { type: 'item.completed', item: { type: 'error', message: 'Aviso de configuración' } },
    { type: 'item.started', item: { type: 'command_execution', command: 'npm test' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Primero' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Después' } },
    { type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 7 } },
  ].flatMap((raw) => parseCodexEvent(raw, state));
  assert.deepEqual(events[0], { type: 'session', sessionId: 't1', model: null });
  assert.deepEqual(events[1], { type: 'notice', text: 'Aviso de configuración' });
  assert.deepEqual(events[2], { type: 'tool', name: 'Orden', detail: 'npm test' });
  assert.deepEqual(events.slice(3, 5).map((event) => (event.type === 'delta' ? event.text : '')), ['Primero', '\n\nDespués']);
  assert.equal(events.at(-1)?.type, 'done');
  assert.deepEqual(parseCodexEvent({ type: 'turn.failed', error: { message: 'Sin red' } }, state), [{ type: 'error', message: 'Sin red' }]);
});

// ---- Utilidades ----

test('extrae versiones y limpia la salida de error', () => {
  assert.equal(parseVersion('2.1.332 (Claude Code)'), '2.1.332');
  assert.equal(parseVersion('codex-cli 0.167.0-alpha.3.2'), '0.167.0-alpha.3.2');
  assert.equal(cleanStderr('\u001b[31mfallo\u001b[0m\n\nlínea 2\nlínea 3\nlínea 4'), 'línea 2 línea 3 línea 4');
});

test('Ollama: el tiempo en memoria solo admite las opciones fijas', () => {
  const models = [{ name: 'm', sizeBytes: 1, family: null, parameterSize: null, quantization: null, contextLength: null, capabilities: ['completion'], modifiedAt: null }];
  const base = { model: 'm', messages: [{ role: 'user', content: 'hola' }] };
  assert.equal(validateChatRequest({ ...base, keepAlive: 'unload' }, models).keepAlive, 'unload');
  assert.throws(() => validateChatRequest({ ...base, keepAlive: '999h' }, models));
});


test('Antigravity: mensaje por stdin como JSON, sandbox en solo lectura y conversación continuada', () => {
  const read = validateAgentRequest({ ...BASE, engine: 'antigravity', systemPrompt: 'Modo estudio' });
  const args = buildAgentArgs(read);
  assert.deepEqual(args.slice(0, 5), ['--input-format', 'stream-json', '--output-format', 'stream-json', '-p=']);
  assert.ok(args.includes('--sandbox') && !args.includes('--mode'));
  assert.doesNotMatch(args.join(' '), /dangerously|hola/);
  const line = JSON.parse(agentInput(read).trim());
  assert.equal(line.event, 'user');
  assert.match(line.message.content, /^Modo estudio[\s\S]*hola$/);
  const edit = buildAgentArgs(validateAgentRequest({ ...BASE, engine: 'antigravity', permission: 'edit', resumeId: 'c1' }));
  assert.equal(edit[edit.indexOf('--mode') + 1], 'accept-edits');
  assert.equal(edit[edit.indexOf('--conversation') + 1], 'c1');
});

test('Antigravity: conversación, texto por pasos, herramientas y resultado', () => {
  const state = { textStep: null };
  const events = [
    { event: 'init', conversation_id: 'c1', init: {} },
    { event: 'step_update', step_update: { step_type: 'agent_response', step_index: 1, text_delta: 'Hola' } },
    { event: 'step_update', step_update: { step_type: 'tool', state: 'ACTIVE', tool_name: 'read_file', tool_info: { parameters: { Path: 'a.md' } } } },
    { event: 'step_update', step_update: { step_type: 'tool', state: 'DONE', tool_name: 'read_file' } },
    { event: 'step_update', step_update: { step_type: 'agent_response', step_index: 3, text_delta: 'Listo' } },
    { event: 'result', result: { status: 'SUCCESS', response: 'Hola Listo', duration_seconds: 2.5, usage: { input_tokens: 9, output_tokens: 4 } } },
  ].flatMap((raw) => parseAntigravityEvent(raw, state));
  assert.deepEqual(events[0], { type: 'session', sessionId: 'c1', model: null });
  assert.deepEqual(events[2], { type: 'tool', name: 'read_file', detail: 'a.md' });
  const text = events.filter((event) => event.type === 'delta').map((event) => (event.type === 'delta' ? event.text : ''));
  assert.equal(text[0], 'Hola');
  assert.ok(text[1]?.endsWith('Listo') && text[1].length > 'Listo'.length);
  assert.deepEqual(events.at(-1), { type: 'done', costUsd: null, durationMs: 2500, inputTokens: 9, outputTokens: 4, resultText: 'Hola Listo' });
  assert.equal(parseAntigravityEvent({ event: 'result', result: { status: 'ERROR', response: '' } }, state)[0]?.type, 'error');
});
