import { useCallback } from 'react';
import type { View } from '../../App';
import type { SpaceId } from '../../spaces/spaces';
import { PomodoroMiniWidget } from '../pomodoro/PomodoroMiniWidget';
import { usePomodoro } from '../../contexts/PomodoroContext';
import { useToast } from '../../contexts/ToastContext';
import { useFocusStatus } from '../../hooks/useFocusStatus';
import { NavSidebar, SidebarAction, SidebarSection, type NavGroup } from './NavSidebar';

type StudyPage = View['name'];

const NAV_GROUPS: NavGroup<StudyPage>[] = [
  {
    label: 'Estudio',
    items: [
      { key: 'home', label: 'Inicio', icon: 'home' },
      { key: 'subjects', label: 'Asignaturas', icon: 'book' },
      { key: 'library', label: 'Biblioteca', icon: 'search' },
      { key: 'agenda', label: 'Agenda', icon: 'calendar' },
      { key: 'focus', label: 'Bloqueo', icon: 'shield' },
    ],
  },
  {
    label: 'Progreso',
    items: [{ key: 'stats', label: 'Estadísticas', icon: 'bar-chart' }],
  },
  {
    label: 'Complementos',
    items: [
      { key: 'weather', label: 'Tiempo', icon: 'sun' },
      { key: 'dashboard', label: 'Dashboard', icon: 'layout' },
    ],
  },
  {
    label: 'Aplicación',
    items: [{ key: 'settings', label: 'Ajustes', icon: 'sliders' }],
  },
];

/** Los mismos grupos con el bloqueo en marcha. Constante, para no romper el memo de la lista. */
const BLOCKING_GROUPS = NAV_GROUPS.map((group) => ({
  ...group,
  items: group.items.map((item) => (item.key === 'focus' ? { ...item, live: true } : item)),
}));

interface SidebarProps {
  activeView: View['name'];
  onNavigate: (view: View) => void;
  /** Cambia de espacio o vuelve al selector. Este espacio no se cierra: sigue montado con su estado. */
  onSwitchSpace: (target: SpaceId | 'selector') => void;
}

/** Barra lateral del espacio Estudio: la navegación común más sus acciones rápidas y el Pomodoro. */
export function Sidebar({ activeView, onNavigate, onSwitchSpace }: SidebarProps) {
  const pomodoro = usePomodoro();
  const { showToast } = useToast();
  const blocking = useFocusStatus().active;

  const select = useCallback((key: StudyPage) => onNavigate({ name: key } as View), [onNavigate]);

  const importNotes = () => {
    showToast('Elige una asignatura para importar un apunte.', 'info');
    onNavigate({ name: 'subjects' });
  };

  const startStudySession = () => {
    if (pomodoro.status !== 'running') {
      pomodoro.start();
      showToast('Sesión Pomodoro iniciada.', 'success');
    }
  };

  const running = pomodoro.status === 'running';

  return (
    <NavSidebar
      space="study"
      groups={blocking ? BLOCKING_GROUPS : NAV_GROUPS}
      // La ficha de una asignatura no tiene entrada propia: se marca Asignaturas, que es de donde se llega.
      active={activeView === 'subjectDetail' ? 'subjects' : activeView}
      onSelect={select}
      onSwitchSpace={onSwitchSpace}
      extra={(collapsed) => (
        <SidebarSection label="Acciones rápidas" collapsed={collapsed}>
          <SidebarAction
            icon="plus"
            label="Nueva asignatura"
            collapsed={collapsed}
            onClick={() => onNavigate({ name: 'subjects', openCreateToken: Date.now() })}
          />
          <SidebarAction icon="paperclip" label="Importar apuntes" collapsed={collapsed} onClick={importNotes} />
          <SidebarAction
            icon="play"
            label={running ? 'Sesión en curso' : 'Iniciar sesión de estudio'}
            collapsed={collapsed}
            onClick={startStudySession}
            disabled={running}
          />
        </SidebarSection>
      )}
      footer={(collapsed) => <PomodoroMiniWidget compact={collapsed} />}
    />
  );
}
