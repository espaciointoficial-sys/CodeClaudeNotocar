import { useEffect, useState } from 'react';
import type { FocusBlockStatus, OpenApp } from '@shared/types';
import { normalizeAppName, normalizeSiteKeyword } from '@shared/focus';
import { errorText } from '../ai/format';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Icon } from '../components/ui/Icon';
import { useToast } from '../contexts/ToastContext';
import { useFocusStatus } from '../hooks/useFocusStatus';
import { formatDuration, formatTime } from '../lib/format';
import { loadFocusPrefs, saveFocusPrefs, type FocusPrefs } from '../lib/focusPrefs';
import styles from './Focus.module.css';

interface Suggestion {
  label: string;
  value: string;
}

const APP_SUGGESTIONS: Suggestion[] = [
  { label: 'Discord', value: 'discord' },
  { label: 'Steam', value: 'steam' },
  { label: 'Epic Games', value: 'epicgameslauncher' },
  { label: 'Spotify', value: 'spotify' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'Telegram', value: 'telegram' },
];
const SITE_SUGGESTIONS: Suggestion[] = [
  ...['YouTube', 'Instagram', 'TikTok', 'Twitch', 'Netflix', 'Reddit', 'Facebook'].map((label) => ({
    label,
    value: label.toLowerCase(),
  })),
  { label: 'X (Twitter)', value: 'x.com' },
];
const DURATIONS = [25, 50, 90, 120, 180, 240];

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
  suggestions: { title: string; items: Suggestion[] }[];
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
    if (items.includes(value)) showToast(`${value} ya está en la lista.`, 'info');
    else onChange([...items, value]);
    setDraft('');
  };

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>{title}</h2>
      <p className={styles.hint}>{hint}</p>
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
          spellCheck={false}
          aria-label={`Añadir a ${title.toLowerCase()}`}
        />
        <Button type="submit" icon={<Icon name="plus" size={14} />} disabled={!draft.trim()}>
          Añadir
        </Button>
      </form>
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
      {suggestions.map((group) => {
        const pending = group.items.filter(
          ({ value }) => !items.some((item) => item === value || item.startsWith(`${value}.`)),
        );
        if (pending.length === 0) return null;
        return (
          <div key={group.title} className={styles.suggestions} role="group" aria-label={group.title}>
            <span className={styles.suggestionsTitle}>{group.title}</span>
            {pending.map(({ label, value }) => (
              <button key={value} className={styles.suggestion} onClick={() => add(value)} title={value}>
                + {label}
              </button>
            ))}
          </div>
        );
      })}
    </section>
  );
}

/** Bloqueo en marcha. Se monta solo mientras lo hay, así que el reloj no corre el resto del tiempo. */
function ActiveBlock({
  status,
  onStop,
}: {
  status: Extract<FocusBlockStatus, { active: true }>;
  onStop: () => void;
}) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const progress = Math.min(1, Math.max(0, (now - status.startedAt) / (status.until - status.startedAt)));
  const total = Object.values(status.attempts).reduce((sum, count) => sum + count, 0);

  return (
    <section className={styles.active}>
      <div className={styles.activeTop}>
        <span className={styles.activeIcon}>
          <Icon name="shield" size={26} />
        </span>
        <div className={styles.activeText}>
          <span className={styles.activeLabel}>
            {status.source === 'pomodoro' ? 'Bloqueo activo con el Pomodoro' : 'Bloqueo activo'}
          </span>
          <span className={styles.countdown} role="timer">
            {formatRemaining(status.until - now)}
          </span>
          <span className={styles.hint}>
            Hasta las {formatTime(new Date(status.until).toISOString())}
            {' · '}
            {total === 0 ? 'sin distracciones por ahora' : `${total} ${total === 1 ? 'distracción evitada' : 'distracciones evitadas'}`}
          </span>
        </div>
        <Button onClick={onStop}>Detener</Button>
      </div>
      <div className={styles.progress} aria-hidden="true">
        <span style={{ transform: `scaleX(${progress})` }} />
      </div>
      <ul className={styles.chips} aria-label="Bloqueado ahora">
        {[...status.apps, ...status.sites].map((name) => (
          <li key={name} className={`${styles.chip} ${styles.chipStatic}`}>
            {name}
            {status.attempts[name] ? (
              <span className={styles.count} aria-label={`${status.attempts[name]} intentos`}>
                {status.attempts[name]}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Bloqueo de distracciones: cierra programas y aparta del primer plano los sitios web elegidos
 * durante un tiempo fijo o mientras dura la concentración del Pomodoro.
 */
export function Focus() {
  const { showToast } = useToast();
  const status = useFocusStatus();
  const [prefs, setPrefs] = useState<FocusPrefs>(loadFocusPrefs);
  const [openApps, setOpenApps] = useState<OpenApp[]>([]);
  const [confirm, setConfirm] = useState<'start' | 'stop' | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    // Solo es una ayuda para elegir: si la consulta falla, quedan el campo y las sugerencias fijas.
    window.api.focus.openApps().then(setOpenApps, () => undefined);
  }, []);

  const update = (patch: Partial<FocusPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveFocusPrefs(next);
  };

  const start = async () => {
    setConfirm(null);
    setStarting(true);
    try {
      await window.api.focus.start({ apps: prefs.apps, sites: prefs.sites, minutes: prefs.minutes });
      showToast('Bloqueo activado. ¡A estudiar!', 'success');
    } catch (error) {
      showToast(errorText(error, 'No se pudo activar el bloqueo.'), 'error');
    } finally {
      setStarting(false);
    }
  };

  const stop = async () => {
    setConfirm(null);
    try {
      await window.api.focus.stop();
      showToast('Bloqueo detenido.', 'info');
    } catch (error) {
      showToast(errorText(error, 'No se pudo detener el bloqueo.'), 'error');
    }
  };

  const nothing = prefs.apps.length === 0 && prefs.sites.length === 0;
  // Un programa abierto que ya sale en «Abiertos ahora» no se repite entre los habituales.
  const openNames = new Set(openApps.map((app) => app.name));

  return (
    <div>
      <PageHeader
        title="Bloqueo de distracciones"
        description="Cierra programas y aparta los sitios web que te distraen mientras estudias. Todo ocurre en tu equipo."
      />
      <div className="page-body">
        {status.active ? (
          <>
            <ActiveBlock status={status} onStop={() => setConfirm('stop')} />
            <p className={styles.hint}>Para cambiar las listas, detén antes el bloqueo.</p>
          </>
        ) : (
          <>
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
                      {formatDuration(minutes * 60)}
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
                Activarlo también en cada concentración del Pomodoro
              </label>
            </section>

            <div className={styles.grid}>
              <BlockList
                title="Programas"
                hint="Se les pide que se cierren y, si a los 5 segundos siguen abiertos, se cierran a la fuerza."
                placeholder="Ej. discord"
                items={prefs.apps}
                suggestions={[
                  { title: 'Abiertos ahora', items: openApps.map(({ name, label }) => ({ label, value: name })) },
                  { title: 'Habituales', items: APP_SUGGESTIONS.filter(({ value }) => !openNames.has(value)) },
                ]}
                normalize={normalizeAppName}
                invalidMessage="Ese programa no se puede bloquear: es del sistema o el nombre no es válido."
                onChange={(apps) => update({ apps })}
              />
              <BlockList
                title="Sitios web"
                hint="Si los abres en el navegador, la ventana se minimiza y tienes 6 segundos para cambiar de pestaña."
                placeholder="Ej. youtube.com"
                items={prefs.sites}
                suggestions={[{ title: 'Habituales', items: SITE_SUGGESTIONS }]}
                normalize={normalizeSiteKeyword}
                invalidMessage="Escribe una dirección, como youtube.com, o un nombre de al menos 3 letras."
                onChange={(sites) => update({ sites })}
              />
            </div>
          </>
        )}

        <section className={styles.how}>
          <Icon name="shield" size={16} />
          <p>
            No necesita permisos de administrador, así que es una ayuda y no un candado: funciona mientras Nexus esté
            abierto y se apaga solo al terminar. La dirección de la pestaña se comprueba en tu equipo y no se guarda.
            Compatible con Chrome, Edge, Firefox, Brave, Opera, Vivaldi y Arc.
          </p>
        </section>
      </div>

      {confirm === 'start' && (
        <ConfirmDialog
          title="Empezar a bloquear"
          message={`Si están abiertos, se cerrarán: ${prefs.apps.join(', ')}. Guarda antes lo que tengas en ellos.`}
          confirmLabel="Empezar"
          danger={false}
          onConfirm={() => void start()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {/* Si el bloqueo termina con el diálogo abierto, ya no hay nada que detener. */}
      {confirm === 'stop' && status.active && (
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
