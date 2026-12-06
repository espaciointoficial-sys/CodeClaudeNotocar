// Bloqueo de distracciones mientras se estudia.
//
// Sin permisos de administrador no se puede tocar el archivo hosts ni instalar filtros de red, así
// que el bloqueo actúa sobre lo que el usuario tiene delante: cierra los programas de la lista y,
// si la ventana activa es un navegador que está en un sitio bloqueado, la minimiza. La dirección se
// lee de la barra del navegador con la API de accesibilidad de Windows; si no se ve (por ejemplo, un
// vídeo a pantalla completa) se recurre al título de la ventana. Ni una ni otro salen del bucle.
//
// Lo hace un único PowerShell en bucle (una consulta cada 1,2 s) que termina por sí solo al
// acabar el tiempo o si Nexus deja de existir, para que un cierre inesperado nunca deje el
// bloqueo puesto.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import type { FocusBlockEvent, FocusBlockRequest, FocusBlockStatus, OpenApp } from '@shared/types';
import { ValidationError } from '../lib/util.ts';
import { normalizeAppName, normalizeSiteKeyword } from '../../shared/focus.ts';

const execFileAsync = promisify(execFile);

export const MAX_FOCUS_MINUTES = 240;
const MAX_ITEMS = 40;

/** Navegadores cuya pestaña activa se vigila. El nombre es el del proceso, sin .exe. */
const BROWSERS = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'librewolf', 'waterfox', 'zen'];

export function validateFocusRequest(input: unknown): FocusBlockRequest {
  const value = (input ?? {}) as Record<string, unknown>;
  const list = (raw: unknown, normalize: (item: string) => string | null): string[] => {
    if (!Array.isArray(raw) || raw.length > MAX_ITEMS) throw new ValidationError(`Lista no válida: el máximo son ${MAX_ITEMS} elementos.`);
    const out = new Set<string>();
    for (const item of raw) {
      const normalized = typeof item === 'string' ? normalize(item) : null;
      if (!normalized) throw new ValidationError(`«${String(item)}» no se puede bloquear.`);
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

/** Lee una línea del bucle de PowerShell: "app\tdiscord", "site\tyoutube.com" o "denied\tsteam". */
export function parseWorkerLine(line: string): FocusBlockEvent | null {
  const [kind, rawName = ''] = line.trim().split('\t');
  const name = rawName.toLowerCase();
  if (!name) return null;
  if (kind === 'app' || kind === 'site') return { type: 'blocked', kind, name };
  return kind === 'denied' ? { type: 'denied', name } : null;
}

/**
 * Lo que el bucle necesita para reconocer un sitio: `label` se compara con las partes del dominio
 * ("prime video" → "primevideo") y `word` con el título, solo cuando la dirección no se puede leer.
 */
export function siteRule(name: string): { name: string; label: string; word: string } {
  const main = name.includes('.')
    ? name.split('.').slice(0, -1).reduce((a, b) => (b.length > a.length ? b : a))
    : name;
  return { name, label: name.replaceAll(' ', ''), word: main.length >= 3 ? main : '' };
}

// La configuración llega por una variable de entorno en JSON: nada de lo que escribe el usuario
// forma parte del texto del programa, así que no hay forma de inyectar órdenes.
//
// Programas: al aparecer se les pide que se cierren, como al pulsar la X, y lo que siga abierto a los
// 5 s se cierra a la fuerza. Si a los 12 s continúa ahí, es que se ejecuta como administrador.
// Sitios: tras minimizar hay 6 s de tregua para ese sitio. Sin ella no daría tiempo a cambiar de
// pestaña y el navegador quedaría inservible también para estudiar.
const WORKER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$cfg = $env:NEXUS_FOCUS | ConvertFrom-Json
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace NexusFocus -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int max);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
'@
function Say($kind, $name) { [Console]::Out.WriteLine("$kind" + [char]9 + "$name"); [Console]::Out.Flush() }
function Get-AppKey($process) { $process.ProcessName.ToLower() -replace '[.]root$', '' }
$isEdit = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
function Get-TabHost($hWnd) {
  try {
    $bar = [System.Windows.Automation.AutomationElement]::FromHandle($hWnd).FindFirst('Descendants', $isEdit)
    # Con el cursor en la barra se está escribiendo (y el navegador autocompleta): aún no ha entrado.
    if ($bar.Current.HasKeyboardFocus) { return '' }
    $url = $bar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value.Trim().ToLower()
  } catch { return '' }
  $name = (($url -replace '^[a-z]+://', '') -split '[/?#:]')[0]
  if ($name -match '^[^ ]+[.][^ .]{2,}$') { $name } else { '' }
}
function Test-Site($site, $tabHost, $title) {
  if (-not $tabHost) { return ($site.word -ne '' -and $title.Contains($site.word)) }
  if ($site.name.Contains('.')) { return ($tabHost -eq $site.name -or $tabHost.EndsWith('.' + $site.name)) }
  return (@($tabHost.Split('.') | Select-Object -SkipLast 1) -contains $site.label)
}
$names = @($cfg.apps | ForEach-Object { $_; "$_.root" }); $sites = @($cfg.sites); $browsers = @($cfg.browsers)
$since = @{}; $denied = @{}; $truce = @{}
while ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt $cfg.until -and (Get-Process -Id $cfg.parent)) {
  $now = Get-Date
  if ($names.Count -gt 0) {
    $groups = @(Get-Process -Name $names | Group-Object { Get-AppKey $_ })
    foreach ($key in @($since.Keys)) { if (@($groups | ForEach-Object Name) -notcontains $key) { $since.Remove($key) } }
    foreach ($g in $groups) {
      if (-not $since.ContainsKey($g.Name)) {
        $since[$g.Name] = $now
        Say 'app' $g.Name
        foreach ($p in $g.Group) { [void]$p.CloseMainWindow() }
        continue
      }
      $open = ($now - $since[$g.Name]).TotalSeconds
      if ($open -ge 5) { foreach ($p in $g.Group) { Stop-Process -Id $p.Id -Force } }
      if ($open -ge 12 -and -not $denied[$g.Name]) { $denied[$g.Name] = $true; Say 'denied' $g.Name }
    }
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
      $tabHost = Get-TabHost $h
      foreach ($s in $sites) {
        if (-not (Test-Site $s $tabHost $title)) { continue }
        if (-not $truce[$s.name] -or $now -ge $truce[$s.name]) {
          [void][NexusFocus.Win]::ShowWindow($h, 6)
          $truce[$s.name] = $now.AddSeconds(6)
          Say 'site' $s.name
        }
        break
      }
    }
  }
  Start-Sleep -Milliseconds 1200
}
`;

interface ActiveBlock {
  child: ChildProcess;
  request: FocusBlockRequest;
  startedAt: number;
  until: number;
  attempts: Record<string, number>;
  onEvent: (event: FocusBlockEvent) => void;
}

let active: ActiveBlock | null = null;

export function getFocusStatus(): FocusBlockStatus {
  if (!active) return { active: false };
  const { request, startedAt, until, attempts } = active;
  return { active: true, apps: request.apps, sites: request.sites, startedAt, until, source: request.source ?? 'manual', attempts };
}

/** Apaga el bloqueo, si lo hay. */
export function stopFocusBlock(): void {
  const current = active;
  if (!current) return;
  active = null;
  current.child.kill();
  current.onEvent({ type: 'changed' });
}

/**
 * Arranca el bloqueo (sustituyendo al que hubiera). onEvent recibe los intentos, los cambios de
 * estado y el final. Fuera de Windows se rechaza: todo depende de las API de ventanas de Windows.
 */
export function startFocusBlock(request: FocusBlockRequest, onEvent: (event: FocusBlockEvent) => void): FocusBlockStatus {
  if (process.platform !== 'win32') throw new ValidationError('El bloqueo solo está disponible en Windows.');
  stopFocusBlock();
  const startedAt = Date.now();
  const until = startedAt + request.minutes * 60_000;
  const config = { apps: request.apps, sites: request.sites.map(siteRule), browsers: BROWSERS, until, parent: process.pid };
  const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', WORKER_SCRIPT], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, NEXUS_FOCUS: JSON.stringify(config) },
  });
  const block: ActiveBlock = { child, request, startedAt, until, attempts: {}, onEvent };
  active = block;

  let buffer = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const event = parseWorkerLine(line);
      if (!event || active !== block) continue;
      if (event.type === 'blocked') block.attempts[event.name] = (block.attempts[event.name] ?? 0) + 1;
      onEvent(event);
    }
  });
  const finish = () => {
    // Solo cuenta si sigue siendo el bloqueo vigente: uno sustituido no debe apagar al nuevo.
    if (active !== block) return;
    active = null;
    const total = Object.values(block.attempts).reduce((sum, count) => sum + count, 0);
    onEvent({ type: 'ended', interrupted: Date.now() < until - 2000, attempts: total, source: request.source ?? 'manual' });
  };
  child.on('close', finish);
  child.on('error', finish);
  onEvent({ type: 'changed' });
  return getFocusStatus();
}

/** Convierte "Proceso\tDescripción" por línea en programas que se pueden bloquear, sin repetidos. */
export function parseOpenApps(stdout: string): OpenApp[] {
  const apps = new Map<string, OpenApp>();
  for (const line of stdout.split(/\r?\n/)) {
    const [processName = '', description = ''] = line.split('\t');
    const name = normalizeAppName(processName);
    if (name && !apps.has(name)) apps.set(name, { name, label: description.trim() || processName });
  }
  return [...apps.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Programas con ventana abierta, para elegirlos sin tener que saberse el nombre de su proceso. */
export async function listOpenApps(): Promise<OpenApp[]> {
  if (process.platform !== 'win32') return [];
  const command =
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; ' +
    'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -notmatch "overlay" } | ForEach-Object { $_.ProcessName + [char]9 + $_.Description }';
  const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    timeout: 10_000,
  });
  return parseOpenApps(stdout);
}
