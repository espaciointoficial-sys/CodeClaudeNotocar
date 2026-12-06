// Reglas de nombres del bloqueo de distracciones. Las usan la pantalla (para mostrar lo que se va a
// bloquear) y el proceso principal (que es quien decide, porque valida todo lo que llega por IPC).

/** Procesos que nunca se pueden bloquear: cerrarlos rompería Windows, otros programas, Nexus o el propio bloqueo. */
const PROTECTED = new Set([
  'explorer', 'dwm', 'csrss', 'winlogon', 'wininit', 'lsass', 'services', 'svchost', 'smss', 'system',
  'idle', 'registry', 'fontdrvhost', 'sihost', 'ctfmon', 'taskmgr', 'searchhost', 'startmenuexperiencehost',
  'shellexperiencehost', 'runtimebroker', 'securityhealthsystray', 'msmpeng', 'conhost', 'powershell', 'pwsh',
  'applicationframehost', 'textinputhost', 'msedgewebview2', 'audiodg', 'lockapp',
  'nexus study', 'electron',
]);

/** "Discord.exe" → "discord". Devuelve null si no es un nombre de programa válido o está protegido. */
export function normalizeAppName(raw: string): string | null {
  // Algunas aplicaciones de la Microsoft Store se llaman «WhatsApp.Root.exe»: para el usuario es WhatsApp.
  const name = raw.trim().toLowerCase().replace(/\.exe$/, '').replace(/\.root$/, '');
  if (!/^[a-z0-9][a-z0-9 ._-]{0,63}$/.test(name) || PROTECTED.has(name)) return null;
  return name;
}

/**
 * Una dirección se guarda como dominio ("https://www.youtube.com/watch?v=1" → "youtube.com") y
 * bloquea también sus subdominios. Un nombre suelto ("Netflix" → "netflix") bloquea ese nombre con
 * cualquier terminación. Los nombres sueltos necesitan 3 letras para no coincidir con cualquier cosa.
 */
export function normalizeSiteKeyword(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (!/[./]/.test(text)) return /^[\p{L}\p{N}][\p{L}\p{N} -]{2,39}$/u.test(text) ? text : null;
  const host = text.replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0]!.replace(/^(www|m)\./, '');
  return /^(?=.{4,80}$)([\p{L}\p{N}-]+\.)+\p{L}{2,}$/u.test(host) ? host : null;
}
