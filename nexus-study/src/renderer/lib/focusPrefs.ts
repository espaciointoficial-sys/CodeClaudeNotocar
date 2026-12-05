// Preferencias del bloqueo de distracciones. Son del usuario de este equipo y no hace falta
// guardarlas en la base de datos: viven en localStorage, como los modos de trabajo de la IA.

export interface FocusPrefs {
  apps: string[];
  sites: string[];
  minutes: number;
  /** Bloquear también durante cada fase de concentración del Pomodoro. */
  withPomodoro: boolean;
}

const KEY = 'nexus.focus';
const DEFAULTS: FocusPrefs = { apps: [], sites: ['youtube', 'instagram', 'tiktok'], minutes: 50, withPomodoro: false };

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : null;

export function loadFocusPrefs(): FocusPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<FocusPrefs> | null;
    return {
      apps: strings(raw?.apps) ?? DEFAULTS.apps,
      sites: strings(raw?.sites) ?? DEFAULTS.sites,
      minutes: typeof raw?.minutes === 'number' ? raw.minutes : DEFAULTS.minutes,
      withPomodoro: raw?.withPomodoro === true,
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveFocusPrefs(prefs: FocusPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* sin almacenamiento se pierde la preferencia, no el bloqueo */
  }
}
