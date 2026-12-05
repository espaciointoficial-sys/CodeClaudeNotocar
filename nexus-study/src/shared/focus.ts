// Reglas de nombres del bloqueo de distracciones. Las usan la pantalla (para mostrar lo que se va a
// bloquear) y el proceso principal (que es quien decide, porque valida todo lo que llega por IPC).

/** Procesos que nunca se pueden bloquear: cerrarlos rompería Windows, Nexus o el propio bloqueo. */
const PROTECTED = new Set([
  'explorer', 'dwm', 'csrss', 'winlogon', 'wininit', 'lsass', 'services', 'svchost', 'smss', 'system',
  'idle', 'registry', 'fontdrvhost', 'sihost', 'ctfmon', 'taskmgr', 'searchhost', 'startmenuexperiencehost',
  'shellexperiencehost', 'runtimebroker', 'securityhealthsystray', 'msmpeng', 'conhost', 'powershell', 'pwsh',
  'nexus study', 'electron',
]);

/** "Discord.exe" → "discord". Devuelve null si no es un nombre de programa válido o está protegido. */
export function normalizeAppName(raw: string): string | null {
  const name = raw.trim().toLowerCase().replace(/\.exe$/, '');
  if (!/^[a-z0-9][a-z0-9 ._-]{0,63}$/.test(name) || PROTECTED.has(name)) return null;
  return name;
}

/**
 * "https://www.youtube.com/watch?v=1" → "youtube"; "Netflix" → "netflix". Se compara con el título
 * de la pestaña, que es lo único que se puede leer sin permisos, y los títulos llevan el nombre del
 * sitio, no su dominio. Menos de 3 letras coincidiría con casi cualquier título, así que se rechaza.
 */
export function normalizeSiteKeyword(raw: string): string | null {
  let text = raw.trim().toLowerCase();
  if (/[./]/.test(text)) {
    const host = text.replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0] ?? '';
    const labels = host.replace(/^www\./, '').split('.').filter(Boolean);
    text = labels.length > 1 ? labels[labels.length - 2]! : (labels[0] ?? '');
  }
  return /^[\p{L}\p{N}][\p{L}\p{N} -]{2,39}$/u.test(text) ? text : null;
}
