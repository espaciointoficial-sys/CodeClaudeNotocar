import { useEffect, useState } from 'react';
import type { StatsPeriod, StatsSummary } from '@shared/types';
import { PageHeader } from '../components/layout/PageHeader';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon, type IconName } from '../components/ui/Icon';
import { formatDate, formatDuration, pluralize } from '../lib/format';
import styles from './Statistics.module.css';

const PERIOD_LABEL: Record<StatsPeriod, string> = { week: 'Esta semana', month: 'Este mes', all: 'Todo el tiempo' };

function StatTile({ icon, value, label }: { icon: IconName; value: string; label: string }) {
  return (
    <section className={styles.tile}>
      <span className={styles.cardIcon}>
        <Icon name={icon} size={15} />
      </span>
      <span className={styles.tileValue}>{value}</span>
      <span className={styles.tileLabel}>{label}</span>
    </section>
  );
}

function CardHeader({ icon, title }: { icon: IconName; title: string }) {
  return (
    <header className={styles.cardHeader}>
      <span className={styles.cardIcon}>
        <Icon name={icon} size={15} />
      </span>
      <h2 className={styles.cardTitle}>{title}</h2>
    </header>
  );
}

export function Statistics() {
  const [period, setPeriod] = useState<StatsPeriod>('week');
  const [summary, setSummary] = useState<StatsSummary | null>(null);

  useEffect(() => {
    window.api.stats.summary(period).then(setSummary);
  }, [period]);

  if (!summary) return null;

  const hasAnyData = summary.totalStudySeconds > 0 || summary.tasksTotal > 0 || summary.mostOpenedDocuments.length > 0;
  const maxDaySeconds = Math.max(1, ...summary.studyTimeByDay.map((d) => d.seconds));
  const maxSubjectSeconds = Math.max(1, ...summary.studyTimeBySubject.map((s) => s.seconds));

  return (
    <div>
      <PageHeader
        title="Estadísticas"
        description="Tu progreso de estudio a lo largo del tiempo."
        actions={
          <div className={styles.periodSwitch} role="group" aria-label="Periodo">
            {(['week', 'month', 'all'] as StatsPeriod[]).map((p) => (
              <button key={p} data-active={period === p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
                {PERIOD_LABEL[p]}
              </button>
            ))}
          </div>
        }
      />
      <div className="page-body">
        {!hasAnyData ? (
          <EmptyState
            icon="bar-chart"
            title="Todavía no hay datos suficientes"
            description="Estudia con el Pomodoro, completa tareas y consulta apuntes para ver tus estadísticas aquí."
          />
        ) : (
          <div className={styles.layout}>
            <div className={styles.tiles}>
              <StatTile icon="clock" value={formatDuration(summary.totalStudySeconds)} label="Tiempo total de estudio" />
              <StatTile icon="check-circle" value={`${summary.tasksCompleted}/${summary.tasksTotal}`} label="Tareas completadas" />
              <StatTile
                icon="zap"
                value={`${summary.currentStreakDays} ${pluralize(summary.currentStreakDays, 'día', 'días')}`}
                label="Racha de estudio"
              />
            </div>

            <section className={styles.card}>
              <CardHeader icon="bar-chart" title="Tiempo de estudio por día" />
              <div className={styles.dayChart}>
                {summary.studyTimeByDay.map((day) => (
                  <div key={day.date} className={styles.dayBarWrap} title={`${formatDate(day.date)}: ${formatDuration(day.seconds)}`}>
                    <div className={styles.dayBarTrack}>
                      <div
                        className={styles.dayBarFill}
                        data-empty={day.seconds === 0}
                        style={{ height: `${(day.seconds / maxDaySeconds) * 100}%` }}
                      />
                    </div>
                    <span className={styles.dayLabel}>{new Date(day.date).getDate()}</span>
                  </div>
                ))}
              </div>
            </section>

            <div className={styles.split}>
              <section className={`${styles.card} ${styles.wide}`}>
                <CardHeader icon="book" title="Tiempo por asignatura" />
                {summary.studyTimeBySubject.length === 0 ? (
                  <p className={styles.muted}>Aún no hay sesiones registradas.</p>
                ) : (
                  <div className={styles.subjectBars}>
                    {summary.studyTimeBySubject.map((s) => (
                      <div key={s.subjectId} className={styles.subjectRow}>
                        <span className={styles.subjectName}>
                          <span className={styles.dot} style={{ background: s.subjectColor }} />
                          <span className={styles.subjectNameText}>{s.subjectName}</span>
                        </span>
                        <div className={styles.subjectTrack}>
                          <div
                            className={styles.subjectFill}
                            style={{ width: `${(s.seconds / maxSubjectSeconds) * 100}%`, background: s.subjectColor }}
                          />
                        </div>
                        <span className={styles.subjectValue}>{formatDuration(s.seconds)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className={`${styles.card} ${styles.narrow}`}>
                <CardHeader icon="file-text" title="Apuntes más consultados" />
                {summary.mostOpenedDocuments.length === 0 ? (
                  <p className={styles.muted}>Todavía no has abierto ningún apunte.</p>
                ) : (
                  <ol className={styles.docList}>
                    {summary.mostOpenedDocuments.map((doc) => (
                      <li key={doc.documentId}>
                        <span className={styles.docTitle}>{doc.title}</span>
                        <span className={styles.docCount}>{doc.openCount}×</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
