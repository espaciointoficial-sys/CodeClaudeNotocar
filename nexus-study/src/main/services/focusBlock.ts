// Bloqueo de distracciones mientras se estudia.
//
// Sin permisos de administrador no se puede tocar el archivo hosts ni instalar filtros de red, así
// que el bloqueo actúa sobre lo que el usuario tiene delante: cierra los programas de la lista y,
// si la ventana activa es un navegador cuya pestaña coincide con un sitio bloqueado, la minimiza.
// Lo hace un único PowerShell en bucle (una consulta cada 1,2 s) que termina por sí solo al
// acabar el tiempo o si Nexus deja de existir, para que un cierre inesperado nunca deje el
// bloqueo puesto.
import { spawn, type ChildProcess } from 'node:child_process';
import type { FocusBlockEvent, FocusBlockRequest, FocusBlockStatus } from '@shared/types';
import { ValidationError } from '../lib/util.ts';
import { normalizeAppName, normalizeSiteKeyword } from '../../shared/focus.ts';

export const MAX_FOCUS_MINUTES = 240;
const MAX_ITEMS = 40;

/** Navegadores cuya pestaña activa se vigila. El nombre es el del proceso, sin .exe. */
const BROWSERS = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'librewolf', 'waterfox', 'zen'];

export function validateFocusRequest(input: unknown): FocusBlockRequest {
  const value = (input ?? {}) as Record<string, unknown>;
  const list = (raw: unknown, normalize: (item: string) => string | null): string[] => {
    if (!Array.isArray(raw) || raw.length > MAX_ITEMS) throw new ValidationError('Lista no válida.');
    const out = new Set<string>();
    for (const item of raw) {
      const normalized = typeof item === 'string' ? normalize(item) : null;
      if (!normalized) throw new ValidationError(`"${String(item)}" no se puede bloquear.`);
      out.add(normalized);
    }
    return [...out];
  };
  const apps = list(value.apps, normalizeAppName);
  const sites = list(value.sites, normalizeSiteKeyword);
  const minutes = value.minutes;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_FOCUS_MINUTES) {
    throw new ValidationError('Duración no válida.');
  }
  if (apps.length === 0 && sites.length === 0) throw new ValidationError('Añade al menos un programa o un sitio.');
  return { apps, sites, minutes, source: value.source === 'pomodoro' ? 'pomodoro' : 'manual' };
}

/** Lee una línea del bucle de PowerShell: "app\tdiscord", "site\tyoutube" o "end\t". */
export function parseWorkerLine(line: string): FocusBlockEvent | null {
  const [kind, name = ''] = line.trim().split('\t');
  if ((kind === 'app' || kind === 'site') && name) return { type: 'blocked', kind, name: name.toLowerCase() };
  return null;
}

// La configuración llega por una variable de entorno en JSON: nada de lo que escribe el usuario
// forma parte del texto del programa, así que no hay forma de inyectar órdenes.
const WORKER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$cfg = $env:NEXUS_FOCUS | ConvertFrom-Json
Add-Type -Namespace NexusFocus -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int max);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
'@
function Say($kind, $name) { [Console]::Out.WriteLine("$kind" + [char]9 + "$name"); [Console]::Out.Flush() }
$apps = @($cfg.apps); $sites = @($cfg.sites); $browsers = @($cfg.browsers)
while ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt $cfg.until -and (Get-Process -Id $cfg.parent)) {
  if ($apps.Count -gt 0) {
    foreach ($p in @(Get-Process -Name $apps)) { Stop-Process -Id $p.Id -Force; Say 'app' $p.ProcessName }
  }
  if ($sites.Count -gt 0) {
    $h = [NexusFocus.Win]::GetForegroundWindow()
    [uint32]$fpid = 0
    [void][NexusFocus.Win]::GetWindowThreadProcessId($h, [ref]$fpid)
    $fp = Get-Process -Id $fpid
    if ($fp -and ($browsers -contains $fp.ProcessName.ToLower())) {
      $sb = New-Object System.Text.StringBuilder 512
      [void][NexusFocus.Win]::GetWindowText($h, $sb, 512)
      $title = $sb.ToString().ToLower()
      foreach ($s in $sites) { if ($title.Contains($s)) { [void][NexusFocus.Win]::ShowWindow($h, 6); Say 'site' $s; break } }
    }
  }
  Start-Sleep -Milliseconds 1200
}
Say 'end' ''
`;

interface ActiveBlock {
  child: ChildProcess;
  request: FocusBlockRequest;
  until: number;
  blockedCount: number;
}

let active: ActiveBlock | null = null;

export function getFocusStatus(): FocusBlockStatus {
  if (!active) return { active: false };
  const { request, until, blockedCount } = active;
  return { active: true, apps: request.apps, sites: request.sites, until, source: request.source ?? 'manual', blockedCount };
}

/** Apaga el bloqueo, si lo hay. Mata el bucle por su PID (con su árbol), nunca por nombre. */
export function stopFocusBlock(): void {
  const current = active;
  active = null;
  if (current?.child.pid) spawn('taskkill', ['/PID', String(current.child.pid), '/T', '/F'], { windowsHide: true });
}

/**
 * Arranca el bloqueo (sustituyendo al que hubiera). onEvent recibe cada intento bloqueado y el final.
 * Fuera de Windows se rechaza: todo depende de las API de ventanas de Windows.
 */
export function startFocusBlock(request: FocusBlockRequest, onEvent: (event: FocusBlockEvent) => void): FocusBlockStatus {
  if (process.platform !== 'win32') throw new ValidationError('El bloqueo solo está disponible en Windows.');
  stopFocusBlock();
  const until = Date.now() + request.minutes * 60_000;
  const config = { apps: request.apps, sites: request.sites, browsers: BROWSERS, until, parent: process.pid };
  const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', WORKER_SCRIPT], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, NEXUS_FOCUS: JSON.stringify(config) },
  });
  const block: ActiveBlock = { child, request, until, blockedCount: 0 };
  active = block;

  let buffer = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const event = parseWorkerLine(line);
      if (event && active === block) {
        block.blockedCount += 1;
        onEvent(event);
      }
    }
  });
  const finish = () => {
    // Solo cuenta si sigue siendo el bloqueo vigente: uno sustituido no debe apagar al nuevo.
    if (active !== block) return;
    active = null;
    onEvent({ type: 'ended' });
  };
  child.on('close', finish);
  child.on('error', finish);
  return getFocusStatus();
}
