import { useEffect, useState } from 'react';
import type { SubjectWithStats } from '@shared/types';
import { usePomodoro } from '../../contexts/PomodoroContext';
import { Icon } from '../ui/Icon';
import { formatClock } from '../../lib/format';
import styles from './PomodoroMiniWidget.module.css';

const MODE_LABEL = { focus: 'Concentración', short_break: 'Descanso corto', long_break: 'Descanso largo' } as const;

function Ring({ radius, progress, className }: { radius: number; progress: number; className?: string }) {
  const circumference = 2 * Math.PI * radius;
  const size = radius * 2 + 6;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={className} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} className={styles.ringTrack} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        className={styles.ringFill}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - progress)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

/**
 * Pomodoro de la barra lateral de Estudio. Va en el pie fijo de la barra, así que en modo
 * expandido es una tarjeta horizontal y baja (unos 90 px): con el diseño vertical anterior, en
 * una ventana de ~820 px empujaba las acciones rápidas fuera de la vista.
 */
export function PomodoroMiniWidget({ compact = false }: { compact?: boolean }) {
  const pomodoro = usePomodoro();
  const [subjects, setSubjects] = useState<SubjectWithStats[]>([]);

  useEffect(() => {
    window.api.subjects.list(false).then(setSubjects);
  }, []);

  if (!pomodoro.loaded) return null;

  const progress = pomodoro.totalSeconds > 0 ? 1 - pomodoro.remainingSeconds / pomodoro.totalSeconds : 0;
  const subjectName = subjects.find((s) => s.id === pomodoro.subjectId)?.name;
  const isRunning = pomodoro.status === 'running';

  if (compact) {
    // Con la barra contraída el widget queda pegado al borde izquierdo: el tooltip sale hacia la
    // derecha para no cortarse contra el borde de la ventana.
    return (
      <div
        className={styles.compactWidget}
        data-tooltip={`${MODE_LABEL[pomodoro.mode]} · ${formatClock(pomodoro.remainingSeconds)} restante`}
        data-tooltip-side="right"
      >
        <Ring radius={18} progress={progress} className={styles.compactRing} />
        <button
          className={styles.ringButton}
          onClick={isRunning ? pomodoro.pause : pomodoro.start}
          aria-label={isRunning ? 'Pausar' : 'Iniciar'}
        >
          <Icon name={isRunning ? 'pause' : 'play'} size={13} filled={!isRunning} />
        </button>
      </div>
    );
  }

  return (
    <div className={styles.widget} data-status={pomodoro.status}>
      <div className={styles.main}>
        {/* Iniciar/Pausar va dentro del anillo, como en el modo compacto. Su tooltip sale hacia la
            derecha porque arriba se cortaría contra el borde izquierdo de la ventana. */}
        <div className={styles.ringWrap}>
          <Ring radius={17} progress={progress} className={styles.ring} />
          {isRunning ? (
            <button
              className={styles.ringButton}
              onClick={pomodoro.pause}
              data-tooltip="Pausar (Espacio)"
              data-tooltip-side="right"
              aria-label="Pausar"
            >
              <Icon name="pause" size={13} />
            </button>
          ) : (
            <button
              className={styles.ringButton}
              onClick={pomodoro.start}
              data-tooltip="Iniciar (Espacio)"
              data-tooltip-side="right"
              aria-label="Iniciar"
            >
              <Icon name="play" size={13} filled />
            </button>
          )}
        </div>

        <div className={styles.info}>
          <span className={styles.modeLabel}>{MODE_LABEL[pomodoro.mode]}</span>
          <span className={styles.timeRow}>
            <span className={styles.clock}>{formatClock(pomodoro.remainingSeconds)}</span>
            <span className={styles.cycle}>
              {pomodoro.cyclesCompleted % pomodoro.cyclesPerLongBreak}/{pomodoro.cyclesPerLongBreak}
            </span>
          </span>
        </div>

        <div className={styles.controls}>
          <button onClick={pomodoro.reset} data-tooltip="Reiniciar" aria-label="Reiniciar">
            <Icon name="rotate-ccw" size={14} />
          </button>
          <button onClick={pomodoro.finishPhase} data-tooltip="Terminar fase" aria-label="Terminar fase">
            <Icon name="skip-forward" size={14} filled />
          </button>
        </div>
      </div>

      {pomodoro.status === 'idle' ? (
        <select
          className={styles.subjectSelect}
          value={pomodoro.subjectId ?? ''}
          onChange={(e) => pomodoro.setSelection(e.target.value || null, null)}
          aria-label="Asignatura para esta sesión"
        >
          <option value="">Sin asignatura</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      ) : (
        <p className={styles.subjectLabel}>{subjectName ?? 'Sin asignatura'}</p>
      )}
    </div>
  );
}
