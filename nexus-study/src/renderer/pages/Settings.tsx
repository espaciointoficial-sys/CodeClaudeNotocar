import { useEffect, useState, type ReactNode } from 'react';
import type { AppSettings, ThemePreference, WidgetPreferences } from '@shared/types';
import { PageHeader } from '../components/layout/PageHeader';
import { Icon, type IconName } from '../components/ui/Icon';
import { UpdatesSection } from '../components/settings/UpdatesSection';
import { useTheme } from '../contexts/ThemeContext';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useToast } from '../contexts/ToastContext';
import styles from './Settings.module.css';

const WIDGET_LABELS: { key: keyof WidgetPreferences; label: string }[] = [
  { key: 'summary', label: 'Resumen académico' },
  { key: 'gmail', label: 'Gmail' },
  { key: 'discord', label: 'Discord' },
  { key: 'pinterest', label: 'Pinterest' },
];

type PomodoroKey = 'pomodoroFocusMinutes' | 'pomodoroShortBreakMinutes' | 'pomodoroLongBreakMinutes' | 'pomodoroCycles';

const POMODORO_FIELDS: { key: PomodoroKey; label: string }[] = [
  { key: 'pomodoroFocusMinutes', label: 'Concentración (min)' },
  { key: 'pomodoroShortBreakMinutes', label: 'Descanso corto (min)' },
  { key: 'pomodoroLongBreakMinutes', label: 'Descanso largo (min)' },
  { key: 'pomodoroCycles', label: 'Ciclos antes del descanso largo' },
];

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['Ctrl', 'Shift', 'N'], label: 'Nueva asignatura' },
  { keys: ['Ctrl', 'K'], label: 'Buscar en la biblioteca' },
  { keys: ['Espacio'], label: 'Iniciar o pausar el Pomodoro' },
  { keys: ['Esc'], label: 'Salir del modo estudio' },
];

function SettingsCard({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <section className={styles.card}>
      <header className={styles.cardHeader}>
        <span className={styles.cardIcon}>
          <Icon name={icon} size={15} />
        </span>
        <h2 className={styles.cardTitle}>{title}</h2>
      </header>
      <div className={styles.rows}>{children}</div>
    </section>
  );
}

export function Settings() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const { theme, setTheme } = useTheme();
  const pomodoro = usePomodoro();
  const { showToast } = useToast();

  useEffect(() => {
    window.api.settings.get().then(setSettings);
  }, []);

  const persist = async (patch: Partial<AppSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    await window.api.settings.update(patch);
    pomodoro.refreshSettings();
  };

  if (!settings) return null;

  // Cada ajuste es una fila con la etiqueta a la izquierda y el control a la derecha, separadas por
  // una línea fina: la pantalla se lee de arriba abajo como una lista y los controles quedan alineados.
  return (
    <div>
      <PageHeader title="Ajustes" description="Personaliza la apariencia, el Pomodoro y los widgets del dashboard." />
      <div className="page-body">
        <div className={styles.stack}>
          <SettingsCard icon="sun" title="Apariencia">
            <div className={styles.row}>
              <label htmlFor="settings-theme" className={styles.rowLabel}>
                Tema
              </label>
              <select
                id="settings-theme"
                className={`select ${styles.select}`}
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemePreference)}
              >
                <option value="system">Sistema</option>
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </select>
            </div>
          </SettingsCard>

          <SettingsCard icon="clock" title="Pomodoro">
            {POMODORO_FIELDS.map(({ key, label }) => (
              <div key={key} className={styles.row}>
                <label htmlFor={`settings-${key}`} className={styles.rowLabel}>
                  {label}
                </label>
                <input
                  id={`settings-${key}`}
                  type="number"
                  min={1}
                  className={`input ${styles.number}`}
                  value={settings[key]}
                  onChange={(e) => persist({ [key]: Number(e.target.value) || 1 })}
                />
              </div>
            ))}
            <label className={styles.row}>
              <span className={styles.rowText}>
                <span className={styles.rowLabel}>Notificaciones de escritorio</span>
                <span className={styles.rowHint}>Avisar cuando termine una fase del Pomodoro</span>
              </span>
              <input
                type="checkbox"
                className={styles.switch}
                checked={settings.notificationsEnabled}
                onChange={(e) => persist({ notificationsEnabled: e.target.checked })}
              />
            </label>
          </SettingsCard>

          <SettingsCard icon="layout" title="Widgets del Dashboard">
            {WIDGET_LABELS.map(({ key, label }) => (
              <label key={key} className={styles.row}>
                <span className={styles.rowLabel}>{label}</span>
                <input
                  type="checkbox"
                  className={styles.switch}
                  checked={settings.widgets[key]}
                  onChange={(e) =>
                    persist({ widgets: { ...settings.widgets, [key]: e.target.checked } }).then(() =>
                      showToast('Preferencias de widgets actualizadas.', 'success'),
                    )
                  }
                />
              </label>
            ))}
          </SettingsCard>

          <SettingsCard icon="zap" title="Atajos de teclado">
            {SHORTCUTS.map(({ keys, label }) => (
              <div key={label} className={styles.row}>
                <span className={styles.rowLabel}>{label}</span>
                <span className={styles.keys}>
                  {keys.map((key, i) => (
                    <span key={key} className={styles.keyGroup}>
                      {i > 0 && <span className={styles.plus}>+</span>}
                      <kbd>{key}</kbd>
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </SettingsCard>

          <UpdatesSection />
        </div>
      </div>
    </div>
  );
}
