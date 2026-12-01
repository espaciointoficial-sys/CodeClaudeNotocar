import assert from 'node:assert/strict';
import test from 'node:test';
import type { OllamaModel } from '../../shared/types.ts';
import { ValidationError } from '../lib/util.ts';
import { createNdjsonParser, readChatStream, validateChatRequest } from './ollama.ts';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Parte un texto en trozos de bytes en las posiciones dadas, aunque caigan a mitad de un carácter. */
function splitBytes(text: string, cuts: number[]): Uint8Array[] {
  const all = bytes(text);
  const edges = [0, ...cuts, all.length];
  return edges.slice(1).map((end, i) => all.slice(edges[i], end));
}

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

function model(name: string, capabilities: string[] = ['completion']): OllamaModel {
  return {
    name,
    sizeBytes: 1,
    family: null,
    parameterSize: null,
    quantization: null,
    contextLength: null,
    capabilities,
    modifiedAt: null,
  };
}

const MODELS = [model('qwen2.5-coder:7b'), model('gemma4:26b', ['completion', 'thinking'])];

// ---- NDJSON ----

test('reconstruye líneas partidas a mitad de línea y a mitad de un carácter multibyte', () => {
  const text = '{"t":"canción"}\n{"t":"señal 🚀"}\n';
  // "ó" ocupa 2 bytes y el cohete 4: los cortes caen dentro de ambos.
  const oAccent = bytes('{"t":"canci').length + 1;
  const rocket = bytes('{"t":"canción"}\n{"t":"señal ').length + 2;
  const parser = createNdjsonParser();
  const parsed = splitBytes(text, [5, oAccent, rocket]).flatMap((chunk) => parser.push(chunk));
  assert.deepEqual([...parsed, ...parser.flush()], [{ t: 'canción' }, { t: 'señal 🚀' }]);
});

test('devuelve varias líneas que lleguen en el mismo trozo', () => {
  const parser = createNdjsonParser();
  assert.deepEqual(parser.push(bytes('{"a":1}\n{"a":2}\n{"a"')), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parser.push(bytes(':3}\n')), [{ a: 3 }]);
  assert.deepEqual(parser.flush(), []);
});

test('admite finales de línea CRLF e ignora las líneas vacías', () => {
  const parser = createNdjsonParser();
  assert.deepEqual(parser.push(bytes('{"a":1}\r\n\r\n   \n{"a":2}\r')), [{ a: 1 }]);
  assert.deepEqual(parser.push(bytes('\n')), [{ a: 2 }]);
});

test('flush entrega la última línea aunque no acabe en salto de línea', () => {
  const parser = createNdjsonParser();
  assert.deepEqual(parser.push(bytes('{"done":tr')), []);
  assert.deepEqual(parser.push(bytes('ue}')), []);
  assert.deepEqual(parser.flush(), [{ done: true }]);
});

// ---- Validación ----

const userMessage = { role: 'user', content: 'Hola' };

test('rechaza un modelo que Ollama no tiene instalado', () => {
  assert.throws(() => validateChatRequest({ model: 'gpt-x', messages: [userMessage] }, MODELS), ValidationError);
  assert.throws(() => validateChatRequest({ model: 42, messages: [userMessage] }, MODELS), ValidationError);
});

test('rechaza roles desconocidos y conversaciones vacías', () => {
  assert.throws(
    () => validateChatRequest({ model: 'qwen2.5-coder:7b', messages: [{ role: 'tool', content: 'x' }] }, MODELS),
    /rol no válido/,
  );
  assert.throws(() => validateChatRequest({ model: 'qwen2.5-coder:7b', messages: [] }, MODELS), /vacía/);
});

test('rechaza mensajes y conversaciones demasiado largos', () => {
  const long = 'a'.repeat(100_001);
  assert.throws(
    () => validateChatRequest({ model: 'qwen2.5-coder:7b', messages: [{ role: 'user', content: long }] }, MODELS),
    /supera el máximo/,
  );
  const big = Array.from({ length: 5 }, () => ({ role: 'user', content: 'a'.repeat(90_000) }));
  assert.throws(() => validateChatRequest({ model: 'qwen2.5-coder:7b', messages: big }, MODELS), /conversación supera/);
  const many = Array.from({ length: 201 }, () => userMessage);
  assert.throws(() => validateChatRequest({ model: 'qwen2.5-coder:7b', messages: many }, MODELS), /demasiado larga/);
});

test('descarta think si el modelo no razona y lo conserva si sí', () => {
  const plain = validateChatRequest({ model: 'qwen2.5-coder:7b', messages: [userMessage], think: true }, MODELS);
  assert.equal('think' in plain, false);
  const thinking = validateChatRequest({ model: 'gemma4:26b', messages: [userMessage], think: true }, MODELS);
  assert.equal(thinking.think, true);
});

test('valida la temperatura y no deja pasar campos ajenos', () => {
  assert.throws(
    () => validateChatRequest({ model: 'qwen2.5-coder:7b', messages: [userMessage], temperature: 3 }, MODELS),
    /temperatura/,
  );
  const clean = validateChatRequest(
    {
      model: 'qwen2.5-coder:7b',
      messages: [{ role: 'user', content: 'Hola', images: ['x'] }],
      temperature: 0.7,
      keep_alive: -1,
      format: 'json',
    },
    MODELS,
  );
  assert.deepEqual(clean, { model: 'qwen2.5-coder:7b', messages: [userMessage], temperature: 0.7 });
});

// ---- Lectura del stream de chat ----

test('lee un stream partido y separa respuesta, razonamiento y estadísticas', async () => {
  const body = [
    '{"message":{"role":"assistant","content":"","thinking":"Pienso…"},"done":false}',
    '{"message":{"role":"assistant","content":"Hola, "},"done":false}',
    '{"message":{"role":"assistant","content":"qué tal"},"done":false}',
    '{"message":{"role":"assistant","content":""},"done":true,"total_duration":2500000000,' +
      '"load_duration":1000000000,"prompt_eval_count":12,"eval_count":40,"eval_duration":2000000000}',
    '',
  ].join('\n');
  const deltas: [string, string][] = [];
  const stats = await readChatStream(streamOf(splitBytes(body, [7, 70, 71, 130, 200])), (content, thinking) =>
    deltas.push([content, thinking]),
  );
  assert.deepEqual(deltas, [
    ['', 'Pienso…'],
    ['Hola, ', ''],
    ['qué tal', ''],
  ]);
  assert.deepEqual(stats, { promptTokens: 12, outputTokens: 40, totalMs: 2500, loadMs: 1000, tokensPerSecond: 20 });
});

test('convierte un error de Ollama dentro del stream en un error legible', async () => {
  const body = streamOf([bytes('{"error":"model requires more system memory"}\n')]);
  await assert.rejects(readChatStream(body, () => undefined), /Ollama ha devuelto un error: model requires more/);
});

test('avisa si el stream se corta antes del objeto final', async () => {
  const body = streamOf([bytes('{"message":{"content":"Hola"},"done":false}\n')]);
  await assert.rejects(readChatStream(body, () => undefined), /antes de terminar/);
});

test('no inventa tokens por segundo si falta la duración', async () => {
  const body = streamOf([bytes('{"done":true,"eval_count":5}')]);
  const stats = await readChatStream(body, () => undefined);
  assert.equal(stats.tokensPerSecond, null);
  assert.equal(stats.promptTokens, null);
});
