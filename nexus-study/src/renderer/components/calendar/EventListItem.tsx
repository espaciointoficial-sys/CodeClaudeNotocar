import type { AcademicEvent, AcademicEventType } from '@shared/types';
import { Badge } from '../ui/Badge';
import { DropdownMenu } from '../ui/DropdownMenu';
import { Icon } from '../ui/Icon';
import { formatDateTime } from '../../lib/format';
import styles from './EventListItem.module.css';

const TYPE_LABEL: Record<AcademicEventType, string> = {
  exam: 'Examen',
  assignment: 'Entrega',
  class: 'Clase',
  study_session: 'Sesión de estudio',
  other: 'Otro',
};

const TYPE_TONE = {
  exam: 'danger',
  assignment: 'warning',
  class: 'accent',
  study_session: 'success',
  other: 'neutral',
} as const;

interface EventListItemProps {
  event: AcademicEvent;
  subjectLabel?: string;
  subjectColor?: string;
  onEdit?: () => void;
  onDelete?: () => void;
}

export function EventListItem({ event, subjectLabel, subjectColor, onEdit, onDelete }: EventListItemProps) {
  const actions = [
    ...(onEdit ? [{ label: 'Editar', onSelect: onEdit }] : []),
    ...(onDelete ? [{ label: 'Eliminar', danger: true, onSelect: onDelete }] : []),
  ];

  // Mismo esquema que TaskListItem (título arriba, datos debajo) para que tareas y eventos
  // mezclados en una lista se lean como una sola columna.
  return (
    <div className={styles.item}>
      <span className={styles.icon} data-tone={TYPE_TONE[event.type]}>
        <Icon name="calendar" size={18} />
      </span>
      <div className={styles.body}>
        <p className={styles.title}>{event.title}</p>
        <div className={styles.meta}>
          <Badge tone={TYPE_TONE[event.type]}>{TYPE_LABEL[event.type]}</Badge>
          <span className={styles.date}>
            <Icon name="clock" size={12} />
            {formatDateTime(event.startAt)}
          </span>
          {subjectLabel && (
            <span className={styles.subject}>
              {subjectColor && <span className={styles.dot} style={{ background: subjectColor }} />}
              {subjectLabel}
            </span>
          )}
        </div>
        {event.description && <p className={styles.description}>{event.description}</p>}
      </div>
      {actions.length > 0 && <DropdownMenu actions={actions} />}
    </div>
  );
}
