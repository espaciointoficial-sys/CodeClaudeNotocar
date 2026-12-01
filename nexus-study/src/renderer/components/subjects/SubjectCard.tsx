import type { CSSProperties } from 'react';
import type { SubjectWithStats } from '@shared/types';
import { DropdownMenu } from '../ui/DropdownMenu';
import { Badge } from '../ui/Badge';
import { Icon } from '../ui/Icon';
import { formatRelativeDay, pluralize } from '../../lib/format';
import styles from './SubjectCard.module.css';

interface SubjectCardProps {
  subject: SubjectWithStats;
  layout: 'grid' | 'list';
  onOpen: () => void;
  onEdit: () => void;
  onArchiveToggle: () => void;
  onDelete: () => void;
}

export function SubjectCard({ subject, layout, onOpen, onEdit, onArchiveToggle, onDelete }: SubjectCardProps) {
  return (
    <article
      className={layout === 'grid' ? styles.card : styles.row}
      data-archived={subject.status === 'archived'}
      style={{ '--subject-color': subject.color } as CSSProperties}
    >
      <button className={styles.mainArea} onClick={onOpen}>
        <div className={styles.head}>
          <div className={styles.iconBadge}>{subject.icon ?? subject.name.charAt(0).toUpperCase()}</div>
          <div className={styles.info}>
            <h3 className={styles.name}>{subject.name}</h3>
            <p className={styles.meta}>
              {[subject.professor, subject.term].filter(Boolean).join(' · ') || 'Sin detalles adicionales'}
            </p>
          </div>
        </div>
        <div className={styles.stats}>
          <span className={styles.stat}>
            <Icon name="file-text" size={13} />
            {subject.documentCount} {pluralize(subject.documentCount, 'apunte', 'apuntes')}
          </span>
          <span className={styles.stat}>
            <Icon name="check-circle" size={13} />
            {subject.pendingTaskCount} {pluralize(subject.pendingTaskCount, 'tarea pendiente', 'tareas pendientes')}
          </span>
          {subject.nextEventTitle && (
            <Badge tone="accent">
              {subject.nextEventTitle} · {formatRelativeDay(subject.nextEventAt!)}
            </Badge>
          )}
          {subject.status === 'archived' && <Badge>Archivada</Badge>}
        </div>
      </button>
      <div className={styles.menu}>
        <DropdownMenu
          actions={[
            { label: 'Editar', onSelect: onEdit },
            { label: subject.status === 'active' ? 'Archivar' : 'Reactivar', onSelect: onArchiveToggle },
            { label: 'Eliminar', onSelect: onDelete, danger: true },
          ]}
        />
      </div>
    </article>
  );
}
