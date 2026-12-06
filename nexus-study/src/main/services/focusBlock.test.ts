import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAppName, normalizeSiteKeyword } from '../../shared/focus.ts';
import { parseOpenApps, parseWorkerLine, siteRule, validateFocusRequest } from './focusBlock.ts';

test('programas: quita .exe y mayúsculas, y nunca deja bloquear el sistema ni Nexus', () => {
  assert.equal(normalizeAppName('Discord.exe'), 'discord');
  assert.equal(normalizeAppName(' EpicGamesLauncher '), 'epicgameslauncher');
  assert.equal(normalizeAppName('WhatsApp.Root.exe'), 'whatsapp');
  for (const name of ['explorer.exe', 'svchost', 'powershell', 'Nexus Study', 'electron', 'msedgewebview2', '', '../x', 'a;b']) {
    assert.equal(normalizeAppName(name), null, name);
  }
});

test('sitios: de una dirección se queda con el dominio y admite nombres sueltos', () => {
  assert.equal(normalizeSiteKeyword('https://www.youtube.com/watch?v=1'), 'youtube.com');
  assert.equal(normalizeSiteKeyword('instagram.com'), 'instagram.com');
  assert.equal(normalizeSiteKeyword('m.facebook.com'), 'facebook.com');
  assert.equal(normalizeSiteKeyword('Netflix'), 'netflix');
  assert.equal(normalizeSiteKeyword('x.com'), 'x.com');
  // Un nombre suelto de dos letras coincidiría con casi cualquier cosa.
  for (const bad of ['tw', 'http://', '.com', 'a b.com']) assert.equal(normalizeSiteKeyword(bad), null, bad);
  assert.equal(normalizeSiteKeyword('"; rm'), null);
});

test('petición: valida duración, listas y que haya algo que bloquear', () => {
  assert.deepEqual(validateFocusRequest({ apps: ['Discord.exe', 'discord'], sites: ['youtube.com'], minutes: 25 }), {
    apps: ['discord'],
    sites: ['youtube.com'],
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
  assert.deepEqual(parseWorkerLine('denied\tSteam'), { type: 'denied', name: 'steam' });
  assert.equal(parseWorkerLine('app\t'), null);
  assert.equal(parseWorkerLine('basura'), null);
});

test('sitios: lo que se busca en el título cuando no se ve la dirección', () => {
  assert.deepEqual(siteRule('youtube.com'), { name: 'youtube.com', label: 'youtube.com', word: 'youtube' });
  assert.equal(siteRule('bbc.co.uk').word, 'bbc');
  // «x» está en casi todos los títulos: mejor no usarlo.
  assert.equal(siteRule('x.com').word, '');
  assert.equal(siteRule('prime video').label, 'primevideo');
});

test('programas abiertos: descarta los protegidos y los repetidos', () => {
  const out = 'explorer\tExplorador\r\nSpotify\tSpotify\r\nSpotify\tSpotify\r\nWhatsApp.Root\t\r\n';
  assert.deepEqual(parseOpenApps(out), [
    { name: 'spotify', label: 'Spotify' },
    { name: 'whatsapp', label: 'WhatsApp.Root' },
  ]);
});
