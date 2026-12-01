import { useEffect, useState, type ReactNode } from 'react';
import type { AssistantInfo, HomeSummary, OllamaStatus, SubjectWithStats, SystemSnapshot } from '@shared/types';
import { Icon } from '../components/ui/Icon';
import { formatFileSize, formatRelativeDay, pluralize } from '../lib/format';
import { SPACES, type SpaceId } from './spaces';
import styles from './SpaceSelector.module.css';

function greetingNow(): string {
  const hour = new Date().getHours();
  return hour < 6 ? 'Buenas noches' : hour < 13 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches';
}

/** El uso de CPU necesita dos lecturas para existir, así que el selector refresca mientras se ve. */
const SNAPSHOT_INTERVAL_MS = 2000;

/** Lo que se muestra cuando una consulta no ha podido hacerse, en lugar de quedarse cargando. */
const UNAVAILABLE = 'No disponible';

interface SummaryRow {
  label: string;
  value: ReactNode;
}

const DESCRIPTIONS: Record<SpaceId, string> = {
  study: 'Asignaturas, biblioteca, apuntes, tareas, agenda, Pomodoro y tus estadísticas.',
  system: 'Rendimiento, procesos, almacenamiento, red, hardware y seguridad del equipo.',
  ai: 'Tus asistentes de IA instalados y un chat con los modelos que corren en este equipo.',
};

function SpaceCard({
  space,
  rows,
  loading,
  onOpen,
}: {
  space: SpaceId;
  rows: SummaryRow[];
  loading: boolean;
  onOpen: () => void;
}) {
  const meta = SPACES.find((item) => item.id === space)!;
  return (
    // data-space colorea la tarjeta con el acento de su espacio, definido en theme.css.
    <button className={styles.card} data-space={space} onClick={onOpen} aria-label={`Abrir ${meta.label}`}>
      <span className={styles.cardTop}>
        <span className={styles.cardIcon}>
          <Icon name={meta.icon} size={22} />
        </span>
        <kbd className={styles.shortcut} aria-label={`Atajo: tecla ${meta.shortcut}`}>
          {meta.shortcut}
        </kbd>
      </span>
      <span className={styles.cardTitle}>{meta.label}</span>
      <span className={styles.cardText}>{DESCRIPTIONS[space]}</span>
      <dl className={styles.summary}>
        {rows.map((row) => (
          <div key={row.label} className={styles.summaryRow}>
            <dt>{row.label}</dt>
            <dd className={loading ? styles.loading : undefined}>{loading ? 'Cargando…' : row.value}</dd>
          </div>
        ))}
      </dl>
      <span className={styles.open}>
        Abrir
        <Icon name="chevron-right" size={15} />
      </span>
    </button>
  );
}

/**
 * Primera pantalla de la aplicación: elige entre los espacios de trabajo.
 *
 * Los resúmenes son datos reales, nunca de ejemplo: mientras no han llegado se indica que se están
 * cargando, y si una consulta falla se dice que no está disponible en vez de enseñar un cero.
 */
export function SpaceSelector({ onOpen }: { onOpen: (space: SpaceId) => void }) {
  const [greeting] = useState(greetingNow);
  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [subjects, setSubjects] = useState<SubjectWithStats[] | null>(null);
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [ollama, setOllama] = useState<OllamaStatus | 'error' | null>(null);
  const [assistants, setAssistants] = useState<AssistantInfo[] | 'error' | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([window.api.home.summary(), window.api.subjects.list()]).then(
      ([loadedSummary, loadedSubjects]) => {
        if (cancelled) return;
        setSummary(loadedSummary);
        setSubjects(loadedSubjects);
      },
      () => {
        /* si la consulta falla, la tarjeta se queda en "Cargando…" y el resto sigue funcionando */
      },
    );
    // Una sola vez al abrir el selector: el estado de la IA no cambia segundo a segundo.
    window.api.ai.ollamaStatus().then(
      (status) => !cancelled && setOllama(status),
      () => !cancelled && setOllama('error'),
    );
    window.api.ai.assistants().then(
      (list) => !cancelled && setAssistants(list),
      () => !cancelled && setAssistants('error'),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Solo mientras el selector está en pantalla: al entrar en un espacio se desmonta y el intervalo
  // se limpia con él. La consulta es la barata (~1 ms), no la que lanza utilidades del sistema.
  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      window.api.monitor.snapshot().then(
        (next) => {
          if (!cancelled) setSnapshot(next);
        },
        () => {
          /* sin datos del equipo la tarjeta sigue mostrando su estado de carga */
        },
      );
    };
    tick();
    const id = setInterval(tick, SNAPSHOT_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const space = SPACES.find((item) => item.shortcut === event.key);
      if (space) onOpen(space.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpen]);

  const nextEvent = summary?.upcomingEvents[0];
  const pendingTasks = summary?.pendingTasks.length ?? 0;
  const freeSpace = snapshot?.disks.reduce((total, disk) => total + disk.freeBytes, 0) ?? 0;

  const installed = Array.isArray(assistants) ? assistants.filter((item) => item.installed).length : 0;
  const ollamaLabel =
    ollama === 'error' ? UNAVAILABLE : ollama?.reachable ? `En marcha · v${ollama.version ?? '?'}` : 'No responde';
  const modelsLabel =
    ollama === 'error' || !ollama?.reachable
      ? '—'
      : `${ollama.models.length} ${pluralize(ollama.models.length, 'modelo', 'modelos')}`;
  const assistantsLabel =
    assistants === 'error' || assistants === null ? UNAVAILABLE : `${installed} de ${assistants.length} instalados`;

  return (
    <div className={styles.screen}>
      <header className={styles.intro}>
        <span className={styles.brand}>
          <span className={styles.brandMark}>
            <Icon name="book" size={15} />
          </span>
          Nexus Study
        </span>
        <span className={styles.greeting}>{greeting}</span>
        <h1 className={styles.title}>¿Con qué quieres empezar?</h1>
        <p className={styles.subtitle}>
          Tres espacios independientes. Puedes pasar de uno a otro en cualquier momento sin perder lo que estabas
          haciendo.
        </p>
      </header>

      <div className={styles.cards}>
        <SpaceCard
          space="study"
          loading={summary === null}
          onOpen={() => onOpen('study')}
          rows={[
            { label: 'Asignaturas activas', value: subjects?.length ?? 0 },
            { label: 'Tareas pendientes', value: `${pendingTasks} ${pluralize(pendingTasks, 'tarea', 'tareas')}` },
            {
              label: 'Próxima fecha',
              value: nextEvent ? `${nextEvent.title} · ${formatRelativeDay(nextEvent.startAt)}` : 'Nada a la vista',
            },
          ]}
        />

        <SpaceCard
          space="system"
          loading={snapshot === null}
          onOpen={() => onOpen('system')}
          rows={[
            {
              label: 'Uso de CPU',
              value: snapshot?.cpu.usagePercent == null ? 'Midiendo…' : `${Math.round(snapshot.cpu.usagePercent)}%`,
            },
            { label: 'Memoria en uso', value: `${Math.round(snapshot?.memory.usagePercent ?? 0)}%` },
            { label: 'Espacio libre', value: formatFileSize(freeSpace) },
          ]}
        />

        <SpaceCard
          space="ai"
          loading={ollama === null || assistants === null}
          onOpen={() => onOpen('ai')}
          rows={[
            { label: 'Ollama', value: ollamaLabel },
            { label: 'Modelos locales', value: modelsLabel },
            { label: 'Asistentes', value: assistantsLabel },
          ]}
        />
      </div>

      <p className={styles.footNote}>
        Pulsa <kbd>1</kbd>, <kbd>2</kbd> o <kbd>3</kbd> para abrir un espacio y <kbd>Esc</kbd> para volver aquí. Los
        datos del equipo y las conversaciones con modelos locales no salen de tu ordenador.
      </p>
    </div>
  );
}
