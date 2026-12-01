import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ValidationError } from '../lib/util.ts';
import { findInstalledPath, launchAssistant, type LaunchContext } from './assistants.ts';

test('devuelve la primera ruta que existe y null si no hay ninguna', async () => {
  const dir = mkdtempSync(join(os.tmpdir(), 'nexus-assistants-'));
  try {
    const installed = join(dir, 'app.exe');
    writeFileSync(installed, '');
    assert.equal(await findInstalledPath([join(dir, 'no-existe.exe'), installed]), installed);
    assert.equal(await findInstalledPath([join(dir, 'no-existe.exe')]), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rechaza identificadores fuera del catálogo sin abrir nada', async () => {
  let opened = false;
  const ctx: LaunchContext = {
    openPath: async () => {
      opened = true;
      return '';
    },
    chooseFolder: async () => {
      opened = true;
      return null;
    },
  };
  await assert.rejects(launchAssistant('cmd.exe', ctx), ValidationError);
  await assert.rejects(launchAssistant({ id: 'claude-code' }, ctx), ValidationError);
  assert.equal(opened, false);
});
