import { useCallback, useEffect, useState } from 'react';
import type { FocusBlockStatus } from '@shared/types';
import { normalizeAppName, normalizeSiteKeyword } from '@shared/focus';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Icon } from '../components/ui/Icon';
import { useToast } from '../contexts/ToastContext';
import { loadFocusPrefs, saveFocusPrefs, type FocusPrefs } from '../lib/focusPrefs';
import styles from './Focus.module.css';

const APP_SUGGESTIONS: [label: string, name: string][] = [
  ['Discord', 'discord'],
  ['Steam', 'steam'],
  ['Epic Games', 'epicgameslauncher'],
  ['Spotify', 'spotify'],
  ['WhatsApp', 'whatsapp'],
  ['Telegram', 'telegram'],
];
const SITE_SUGGESTIONS = ['YouTube', 'Instagram', 'TikTok', 'Twitch', 'Netflix', 'Reddit', 'Facebook', 'Twitter'];
const DURATIONS = [25, 50, 90, 120, 180];

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Una lista editable de cosas a bloquear: etiquetas que se quitan, un campo y sugerencias de un clic. */
function BlockList({
  title,
  hint,
  placeholder,
  items,
  suggestions,
  normalize,
  invalidMessage,
  onChange,
}: {
  title: string;
  hint: string;
  placeholder: string;
  items: string[];
  suggestions: [label: string, value: string][];
  normalize: (raw: string) => string | null;
  invalidMessage: string;
  onChange: (items: string[]) => void;
}) {
  const { showToast } = useToast();
  const [draft, setDraft] = useState('');

  const add = (raw: string) => {
    const value = normalize(raw);
    if (!value) {
      showToast(invalidMessage, 'error');
      return;
    }
    if (!items.includes(value)) onChange([...items, value]);
    setDraft('');
  };

  const pending = suggestions.filter(([, value]) => !items.includes(value));

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>{title}</h2>
      <p className={styles.hint}>{hint}</p>
      <ul className={styles.chips} aria-label={title}>
        {items.length === 0 && <li className={styles.empty}>Nada todavía.</li>}
        {items.map((item) => (
          <li key={item} className={styles.chip}>
            {item}
            <button onClick={() => onChange(items.filter((other) => other !== item))} aria-label={`Quitar ${item}`}>
              <Icon name="x" size={12} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className={styles.addRow}
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim()) add(draft);
        }}
      >
        <input
          className="input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={placeholder}
          aria-label={`Añadir a ${title.toLowerCase()}`}
        />
        <Button type="submit" icon={<Icon name="plus" size={14} />} disabled={!draft.trim()}>
          Añadir
        </Button>
      </form>
      {pending.length > 0 && (
        <div className={styles.suggestions}>
          {pending.map(([label, value]) => (
            <button key={value} className={styles.suggestion} onClick={() => add(value)}>
              + {label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * Bloqueo de distracciones: cierra programas y aparta del primer plano los sitios web elegidos
 * durante un tiempo fijo o mientras dura la concentración del Pomodoro.
 */
export function Focus() {
  const { showToast } = useToast();
  const [prefs, setPrefs] = useState<FocusPrefs>(loadFocusPrefs);
  const [status, setStatus] = useState<FocusBlockStatus>({ active: false });
  const [now, setNow] = useState(Date.now);
  const [confirm, setConfirm] = useState<'start' | 'stop' | null>(null);
  const [starting, setStarting] = useState(false);

  const refresh = useCallback(() => {
    window.api.focus.status().then(setStatus, () => undefined);
  }, []);

  useEffect(() => {
    refresh();
    return window.api.focus.onEvent(refresh);
  }, [refresh]);

  // El reloj solo corre mientras hay un bloqueo que mostrar.
  useEffect(() => {
    if (!status.active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [status.active]);

  const update = (patch: Partial<FocusPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveFocusPrefs(next);
  };

  const start = async () => {
    setConfirm(null);
    setStarting(true);
    try {
      setStatus(await window.api.focus.start({ apps: prefs.apps, sites: prefs.sites, minutes: prefs.minutes }));
      showToast('Bloqueo activado. ¡A estudiar!', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'No se pudo activar el bloqueo.', 'error');
    } finally {
      setStarting(false);
    }
  };

  const stop = async () => {
    setConfirm(null);
    await window.api.focus.stop();
    refresh();
    showToast('Bloqueo detenido.', 'info');
  };

  const nothing = prefs.apps.length === 0 && prefs.sites.length === 0;

  return (
    <div>
      <PageHeader
        title="Bloqueo de distracciones"
        description="Cierra programas y aparta los sitios web que te distraen mientras estudias. Todo ocurre en tu equipo."
      />
      <div className="page-body">
        {status.active ? (
          <section className={styles.active} aria-live="polite">
            <span className={styles.activeIcon}>
              <Icon name="shield" size={26} />
            </span>
            <div className={styles.activeText}>
              <span className={styles.activeLabel}>
                {status.source === 'pomodoro' ? 'Bloqueo activo con el Pomodoro' : 'Bloqueo activo'}
              </span>
              <span className={styles.countdown}>{formatRemaining(status.until - now)}</span>
              <span className={styles.hint}>
                {[...status.apps, ...status.sites].join(' · ')}
                {status.blockedCount > 0 &&
                  ` — ${status.blockedCount} ${status.blockedCount === 1 ? 'intento bloqueado' : 'intentos bloqueados'}`}
              </span>
            </div>
            <Button onClick={() => setConfirm('stop')}>Detener</Button>
          </section>
        ) : (
          <section className={styles.startBar}>
            <label className={styles.duration}>
              Durante
              <select
                className="select"
                value={prefs.minutes}
                onChange={(event) => update({ minutes: Number(event.target.value) })}
              >
                {DURATIONS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes < 60 ? `${minutes} min` : `${minutes / 60} h`.replace('.5', ',5')}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="primary"
              icon={<Icon name="shield" size={15} />}
              loading={starting}
              disabled={nothing}
              onClick={() => (prefs.apps.length > 0 ? setConfirm('start') : void start())}
            >
              Empezar a bloquear
            </Button>
            <label className={styles.toggle}>
              <input
                type="checkbox"
                checked={prefs.withPomodoro}
                onChange={(event) => update({ withPomodoro: event.target.checked })}
              />
              Activarlo solo en cada concentración del Pomodoro
            </label>
          </section>
        )}

        <div className={styles.grid}>
          <BlockList
            title="Programas"
            hint="Se cierran al empezar y cada vez que intentes abrirlos. Usa el nombre del programa, como aparece en el Administrador de tareas."
            placeholder="Ej. discord"
            items={prefs.apps}
            suggestions={APP_SUGGESTIONS}
            normalize={normalizeAppName}
            invalidMessage="Ese programa no se puede bloquear: es del sistema o el nombre no es válido."
            onChange={(apps) => update({ apps })}
          />
          <BlockList
            title="Sitios web"
            hint="Si la pestaña activa del navegador es uno de estos sitios, la ventana se minimiza. Puedes pegar la dirección o escribir el nombre."
            placeholder="Ej. youtube.com"
            items={prefs.sites}
            suggestions={SITE_SUGGESTIONS.map((label) => [label, label.toLowerCase()])}
            normalize={normalizeSiteKeyword}
            invalidMessage="Escribe la dirección o un nombre de al menos 3 letras."
            onChange={(sites) => update({ sites })}
          />
        </div>
        {status.active && <p className={styles.hint}>Los cambios en las listas se aplican la próxima vez que empieces a bloquear.</p>}

        <section className={styles.how}>
          <Icon name="alert-triangle" size={16} />
          <p>
            Funciona sin permisos de administrador, así que no es infranqueable: el bloqueo vive mientras Nexus esté
            abierto y se apaga solo al terminar el tiempo. Los sitios se detectan por el título de la pestaña en
            Chrome, Edge, Firefox, Brave, Opera, Vivaldi y Arc.
          </p>
        </section>
      </div>

      {confirm === 'start' && (
        <ConfirmDialog
          title="Empezar a bloquear"
          message={`Si están abiertos, se cerrarán sin preguntar: ${prefs.apps.join(', ')}. Guarda antes lo que tengas en ellos.`}
          confirmLabel="Empezar"
          danger={false}
          onConfirm={() => void start()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'stop' && (
        <ConfirmDialog
          title="Detener el bloqueo"
          message="¿Seguro? Aún queda tiempo de concentración."
          confirmLabel="Detener"
          onConfirm={() => void stop()}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
