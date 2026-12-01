// Asistentes de IA instalados en el equipo (Antigravity, Claude, Codex…).
//
// Seguridad: el catálogo de abajo es una lista blanca fija. El renderer solo envía un identificador;
// la ruta del ejecutable sale siempre de este archivo y nunca de la interfaz. Este módulo solo
// comprueba si cada aplicación está y la abre; conversar con Claude y Codex sin salir de Nexus es
// cosa de agents.ts, que fija permisos y carpeta de trabajo antes de ejecutar nada.
//
// Este módulo no importa Electron: el proceso principal le pasa openPath y el diálogo de carpeta.
// Así la detección puede probarse con node:test en el propio equipo.
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import type { AssistantInfo } from '../../shared/types.ts';
import { ValidationError } from '../lib/util.ts';

interface AssistantDefinition extends Omit<AssistantInfo, 'installed'> {
  /** Rutas donde suele instalarse en cada sistema; vale la primera que exista. */
  paths: Partial<Record<NodeJS.Platform, string[]>>;
}

const HOME = os.homedir();
const LOCAL_APP_DATA = process.env.LOCALAPPDATA ?? join(HOME, 'AppData', 'Local');
const APP_DATA = process.env.APPDATA ?? join(HOME, 'AppData', 'Roaming');
/** Alias de ejecución de las aplicaciones de la Microsoft Store. */
const WINDOWS_APPS = join(LOCAL_APP_DATA, 'Microsoft', 'WindowsApps');
const CLAUDE_CLI_UNIX = [join(HOME, '.local', 'bin', 'claude'), '/usr/local/bin/claude'];

const CATALOG: AssistantDefinition[] = [
  {
    id: 'antigravity',
    name: 'Antigravity',
    vendor: 'Google',
    description: 'Editor de código con agentes de IA de Google. Abre la aplicación.',
    runs: 'cloud',
    launch: 'app',
    paths: {
      win32: [join(LOCAL_APP_DATA, 'Programs', 'antigravity', 'Antigravity.exe')],
      darwin: ['/Applications/Antigravity.app'],
    },
  },
  {
    id: 'claude-desktop',
    name: 'Claude',
    vendor: 'Anthropic',
    description: 'La aplicación de escritorio de Claude para conversar. Abre la aplicación.',
    runs: 'cloud',
    launch: 'app',
    paths: { win32: [join(WINDOWS_APPS, 'claude-desktop.exe')], darwin: ['/Applications/Claude.app'] },
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    vendor: 'Anthropic',
    description: 'Asistente de programación para la consola. Te pide una carpeta y abre allí una consola nueva.',
    runs: 'cloud',
    launch: 'terminal',
    paths: {
      win32: [join(HOME, '.local', 'bin', 'claude.exe'), join(APP_DATA, 'npm', 'claude.cmd')],
      darwin: CLAUDE_CLI_UNIX,
      linux: CLAUDE_CLI_UNIX,
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    vendor: 'OpenAI',
    description: 'La aplicación de escritorio de ChatGPT, con Codex para programar. Abre la aplicación.',
    runs: 'cloud',
    launch: 'app',
    paths: {
      win32: [join(WINDOWS_APPS, 'chatgpt-desktop.exe')],
      darwin: ['/Applications/Codex.app', '/Applications/ChatGPT.app'],
    },
  },
  {
    id: 'ollama-app',
    name: 'Ollama',
    vendor: 'Ollama',
    description: 'Ejecuta modelos de IA en este equipo. Abre su aplicación; sus modelos también se usan desde aquí.',
    runs: 'local',
    launch: 'app',
    paths: {
      win32: [join(LOCAL_APP_DATA, 'Programs', 'Ollama', 'ollama app.exe')],
      darwin: ['/Applications/Ollama.app'],
    },
  },
  {
    id: 'nexa',
    name: 'Nexa CLI',
    vendor: 'Nexa AI',
    description: 'Herramienta para descargar y ejecutar modelos de IA en este equipo. Abre su lanzador.',
    runs: 'local',
    launch: 'app',
    paths: { win32: [join(LOCAL_APP_DATA, 'Nexa CLI', 'nexa-cli-launcher.exe')] },
  },
  {
    id: 'pinokio',
    name: 'Pinokio',
    vendor: 'Pinokio',
    description: 'Instala y abre aplicaciones de IA locales con un clic. Abre la aplicación.',
    runs: 'local',
    launch: 'app',
    paths: {
      win32: [join(LOCAL_APP_DATA, 'Programs', 'Pinokio', 'Pinokio.exe')],
      darwin: ['/Applications/Pinokio.app'],
    },
  },
];

/**
 * Devuelve la primera ruta que existe. Se usa lstat a propósito: los alias de la Microsoft Store
 * (WindowsApps\claude-desktop.exe…) son puntos de reanálisis que stat no puede seguir y responde
 * EACCES, aunque la aplicación esté instalada.
 */
export async function findInstalledPath(candidates: readonly string[]): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      await fs.lstat(candidate);
      return candidate;
    } catch {
      // No está en esta ruta; se prueba la siguiente.
    }
  }
  return null;
}

function executableOf(definition: AssistantDefinition): Promise<string | null> {
  return findInstalledPath(definition.paths[process.platform] ?? []);
}

export async function listAssistants(): Promise<AssistantInfo[]> {
  return Promise.all(
    CATALOG.map(async ({ paths, ...info }) => ({
      ...info,
      installed: (await findInstalledPath(paths[process.platform] ?? [])) !== null,
    })),
  );
}

export interface LaunchContext {
  /** shell.openPath de Electron: devuelve un texto con el error, o vacío si ha ido bien. */
  openPath: (path: string) => Promise<string>;
  /** Pide una carpeta al usuario; null si cancela. */
  chooseFolder: () => Promise<string | null>;
}

/**
 * Abre una consola nueva en la carpeta elegida con Claude Code dentro. La carpeta va como cwd y
 * nunca dentro del comando, así que su nombre no puede inyectar nada.
 */
async function openTerminal(executable: string, folder: string): Promise<void> {
  if (process.platform === 'win32') {
    // cmd.exe tomaría estos caracteres como órdenes o variables; las rutas normales no los llevan.
    if (/["%&<>()@^|]/.test(executable)) {
      throw new ValidationError('La ruta de Claude Code tiene caracteres que la consola no admite. Ábrelo desde tu terminal.');
    }
    // cmd.exe no puede trabajar en una carpeta de red y se iría a C:\Windows sin avisar.
    if (folder.startsWith('\\\\')) throw new ValidationError('Elige una carpeta de este equipo, no de la red.');
    // detached deja a cmd.exe sin consola (comprobado), así que es "start" quien abre una ventana
    // nueva y visible; además el proceso sobrevive aunque se cierre Nexus Study. cmd /k mantiene la
    // ventana abierta al salir de Claude Code para que se vea cualquier error.
    await spawnDetached('cmd.exe', ['/s', '/c', `"start "Claude Code" cmd.exe /k "${executable}""`], folder, true);
    return;
  }
  if (process.platform === 'darwin') {
    // macOS: abre Terminal en la carpeta; desde ahí se escribe claude.
    await spawnDetached('open', ['-a', 'Terminal', folder], folder, false);
    return;
  }
  throw new ValidationError('En este sistema abre Claude Code desde tu terminal con el comando claude.');
}

/** Lanza un proceso independiente y espera a saber si ha arrancado, para no perder el error. */
function spawnDetached(command: string, args: string[], cwd: string, verbatim: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      windowsVerbatimArguments: verbatim,
    });
    child.once('error', () => reject(new ValidationError('No se ha podido abrir la consola.')));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** Abre un asistente del catálogo. Devuelve false si el usuario cancela la elección de carpeta. */
export async function launchAssistant(id: unknown, ctx: LaunchContext): Promise<boolean> {
  const definition = typeof id === 'string' ? CATALOG.find((item) => item.id === id) : undefined;
  if (!definition) throw new ValidationError('Ese asistente no está en la lista de Nexus Study.');

  const executable = await executableOf(definition);
  if (!executable) throw new ValidationError(`${definition.name} no está instalado en este equipo.`);

  if (definition.launch === 'app') {
    const error = await ctx.openPath(executable);
    if (error) throw new ValidationError(`No se ha podido abrir ${definition.name}: ${error}`);
    return true;
  }

  const folder = await ctx.chooseFolder();
  if (!folder) return false;
  await openTerminal(executable, folder);
  return true;
}
