import type { ReactNode } from 'react';
import { Icon, type IconName } from '../components/ui/Icon';
import { NOT_AVAILABLE } from './format';
import styles from './System.module.css';

/** Barra de porcentaje con un color de aviso cuando el recurso empieza a escasear. */
export function UsageBar({ percent }: { percent: number }) {
  const level = percent >= 90 ? 'high' : percent >= 75 ? 'medium' : 'low';
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div className={styles.barTrack}>
      {/* scaleX en vez de width: el cambio se compone en la GPU sin volver a maquetar ni repintar. */}
      <div className={styles.barFill} data-level={level} style={{ transform: `scaleX(${clamped / 100})` }} />
    </div>
  );
}

/**
 * Gráfico de línea mínimo: un <polyline> normalizado dentro de un viewBox de 100×100 que el CSS
 * estira al ancho disponible. No hace falta ninguna librería de gráficos para dibujar sesenta
 * puntos, y evitarla ahorra tanto tamaño de paquete como trabajo en cada repintado.
 */
export function Sparkline({ values, max, label }: { values: number[]; max?: number; label: string }) {
  if (values.length < 2) {
    return <p className={styles.sparkEmpty}>Recogiendo datos…</p>;
  }
  const top = Math.max(max ?? 0, ...values, 1);
  const step = 100 / (values.length - 1);
  const points = values
    .map((value, index) => `${(index * step).toFixed(2)},${(100 - (value / top) * 100).toFixed(2)}`)
    .join(' ');
  return (
    <svg className={styles.spark} viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label}>
      {/* Relleno plano y muy tenue bajo la línea. Sin degradado: varios gráficos en la misma
          pantalla chocarían por el id del <linearGradient>. */}
      <path className={styles.sparkArea} d={`M0,100 L${points} L100,100 Z`} />
      {/* non-scaling-stroke evita que el estirado horizontal deforme el grosor de la línea. */}
      <polyline points={points} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface CardProps {
  icon: IconName;
  title: string;
  children?: ReactNode;
  /** Texto a la derecha del título, para un valor secundario o una etiqueta. */
  aside?: ReactNode;
  /** Clase extra para variantes de la tarjeta, como la de métrica. */
  className?: string;
}

/** Tarjeta contenedora. Lo que va dentro lo decide cada pantalla. */
export function SectionCard({ icon, title, aside, className, children }: CardProps) {
  return (
    <section className={className ? `${styles.card} ${className}` : styles.card}>
      <div className={styles.cardHead}>
        <span className={styles.cardIcon}>
          <Icon name={icon} size={16} />
        </span>
        <h2>{title}</h2>
        {aside ? <span className={styles.cardAside}>{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

interface MetricCardProps extends CardProps {
  value: string;
  caption?: ReactNode;
  percent?: number;
}

/**
 * Tarjeta de una métrica: valor grande, barra opcional y un pie explicativo. Lo que se pase como
 * hijo (un gráfico, unos datos) va al fondo de la tarjeta, alineado con el de sus vecinas de fila.
 */
export function MetricCard({ icon, title, aside, value, caption, percent, className, children }: MetricCardProps) {
  return (
    <SectionCard
      icon={icon}
      title={title}
      aside={aside}
      className={className ? `${styles.metricCard} ${className}` : styles.metricCard}
    >
      <p className={styles.metricValue}>{value}</p>
      {percent !== undefined && <UsageBar percent={percent} />}
      {caption ? <p className={styles.caption}>{caption}</p> : null}
      {children ? <div className={styles.metricFoot}>{children}</div> : null}
    </SectionCard>
  );
}

export type InfoRow = [label: string, value: ReactNode];

/** Lista de pares dato/valor. Lo que el sistema no informa se muestra como "No disponible". */
export function InfoList({ rows }: { rows: InfoRow[] }) {
  return (
    <dl className={styles.infoList}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value == null || value === '' ? NOT_AVAILABLE : value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Hueco con explicación para lo que este sistema operativo no permite consultar. */
export function Unavailable({ children }: { children: ReactNode }) {
  return <p className={styles.unavailable}>{children}</p>;
}

/** Aviso discreto: informa de algo que conviene saber, sin alarmar ni pedir nada. */
export function AlertList({ alerts }: { alerts: { id: string; text: string }[] }) {
  if (alerts.length === 0) return null;
  return (
    <section className={styles.alerts} aria-label="Estado del equipo">
      {alerts.map((alert) => (
        <p key={alert.id} className={styles.alert}>
          <Icon name="alert-triangle" size={15} />
          {alert.text}
        </p>
      ))}
    </section>
  );
}
