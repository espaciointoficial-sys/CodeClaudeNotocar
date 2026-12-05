import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAppName, normalizeSiteKeyword } from '../../shared/focus.ts';
import { parseWorkerLine, validateFocusRequest } from './focusBlock.ts';

test('programas: quita .exe y mayúsculas, y nunca deja bloquear el sistema ni Nexus', () => {
  assert.equal(normalizeAppName('Discord.exe'), 'discord');
  assert.equal(normalizeAppName(' EpicGamesLauncher '), 'epicgameslauncher');
  for (const name of ['explorer.exe', 'svchost', 'powershell', 'Nexus Study', 'electron', '', '../x', 'a;b']) {
    assert.equal(normalizeAppName(name), null, name);
  }
});

test('sitios: de una dirección se queda con el nombre del sitio, que es lo que sale en el título', () => {
  assert.equal(normalizeSiteKeyword('https://www.youtube.com/watch?v=1'), 'youtube');
  assert.equal(normalizeSiteKeyword('instagram.com'), 'instagram');
  assert.equal(normalizeSiteKeyword('m.facebook.com'), 'facebook');
  assert.equal(normalizeSiteKeyword('Netflix'), 'netflix');
  // Dos letras coincidirían con casi cualquier pestaña.
  assert.equal(normalizeSiteKeyword('x.com'), null);
  assert.equal(normalizeSiteKeyword('"; rm'), null);
});

test('petición: valida duración, listas y que haya algo que bloquear', () => {
  assert.deepEqual(validateFocusRequest({ apps: ['Discord.exe', 'discord'], sites: ['youtube.com'], minutes: 25 }), {
    apps: ['discord'],
    sites: ['youtube'],
    minutes: 25,
    source: 'manual',
  });
  assert.throws(() => validateFocusRequest({ apps: [], sites: [], minutes: 25 }));
  assert.throws(() => validateFocusRequest({ apps: ['discord'], sites: [], minutes: 0 }));
  assert.throws(() => validateFocusRequest({ apps: ['discord'], sites: [], minutes: 241 }));
  assert.throws(() => validateFocusRequest({ apps: ['explorer'], sites: [], minutes: 25 }));
  assert.throws(() => validateFocusRequest({ apps: 'discord', sites: [], minutes: 25 }));
});

test('lee las líneas del bucle de bloqueo', () => {
  assert.deepEqual(parseWorkerLine('app\tDiscord\r'), { type: 'blocked', kind: 'app', name: 'discord' });
  assert.deepEqual(parseWorkerLine('site\tyoutube'), { type: 'blocked', kind: 'site', name: 'youtube' });
  assert.equal(parseWorkerLine('end\t'), null);
  assert.equal(parseWorkerLine('basura'), null);
});
