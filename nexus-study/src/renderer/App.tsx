import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { PomodoroProvider } from './contexts/PomodoroContext';
import { ViewerProvider, useViewer } from './contexts/ViewerContext';
import { UpdateReadyBanner } from './components/updates/UpdateReadyBanner';
import { SpaceSelector } from './spaces/SpaceSelector';
import type { SpaceId } from './spaces/spaces';

// El visor arrastra pdf.js (~1,4 MB). Cargándolo aparte, el arranque no paga ese coste hasta que
// se abre el primer documento; el visor ya se pintaba en blanco mientras cargaba el archivo, así
// que el retardo del import no cambia nada visible.
const DocumentViewerModal = lazy(() =>
  import('./components/viewer/DocumentViewerModal').then((module) => ({ default: module.DocumentViewerModal })),
);

// Los espacios se cargan aparte por el mismo motivo: al abrir la aplicación solo se ve el
// selector, así que no tiene sentido analizar el código de ninguno hasta que se entra en él.
const StudyWorkspace = lazy(() =>
  import('./spaces/StudyWorkspace').then((module) => ({ default: module.StudyWorkspace })),
);
const SystemWorkspace = lazy(() =>
  import('./system/SystemWorkspace').then((module) => ({ default: module.SystemWorkspace })),
);
const AiWorkspace = lazy(() => import('./ai/AiWorkspace').then((module) => ({ default: module.AiWorkspace })));

export type SubjectTab = 'documents' | 'notes' | 'tasks' | 'calendar' | 'progress';

/** Pantallas del espacio Estudio. Sistema e IA tienen su propia navegación, aparte. */
export type View =
  | { name: 'home' }
  | { name: 'subjects'; openCreateToken?: number }
  | { name: 'subjectDetail'; subjectId: string; tab?: SubjectTab }
  | { name: 'library'; searchFocus?: boolean }
  | { name: 'agenda' }
  | { name: 'focus' }
  | { name: 'stats' }
  | { name: 'weather' }
  | { name: 'dashboard' }
  | { name: 'settings' };

type Space = 'selector' | SpaceId;

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/**
 * Enrutado entre los espacios de trabajo.
 *
 * Cada espacio se monta la primera vez que se entra en él y a partir de ahí se queda montado,
 * oculto con CSS mientras no es el activo. Así cambiar de espacio conserva todo lo que había en
 * marcha —formularios, importaciones, una conversación con un modelo local, la pantalla en la
 * que estabas— y el Pomodoro, que vive por encima de todos, sigue corriendo pase lo que pase. Un
 * espacio oculto no cuesta nada: el navegador no pinta lo que está en display:none, y los
 * espacios que consultan datos detienen sus consultas en cuanto dejan de estar activos.
 */
function AppShell() {
  const [space, setSpace] = useState<Space>('selector');
  const [visited, setVisited] = useState<Record<SpaceId, boolean>>({ study: false, system: false, ai: false });
  const { openDocumentId } = useViewer();

  const openSpace = useCallback((next: SpaceId) => {
    setVisited((current) => (current[next] ? current : { ...current, [next]: true }));
    setSpace(next);
  }, []);

  const switchSpace = useCallback(
    (target: SpaceId | 'selector') => (target === 'selector' ? setSpace('selector') : openSpace(target)),
    [openSpace],
  );

  // El acento de cada espacio se define en theme.css colgado de data-space en <html>. Al ir en la
  // raíz lo heredan también los diálogos y menús, que se pintan fuera del espacio con portales.
  useEffect(() => {
    const root = document.documentElement;
    if (space === 'selector') root.removeAttribute('data-space');
    else root.setAttribute('data-space', space);
  }, [space]);

  useEffect(() => {
    if (space === 'selector') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // El visor y los diálogos también se cierran con Escape y tienen prioridad: primero se sale
      // de lo que esté abierto encima y solo después del espacio.
      if (openDocumentId || document.querySelector('[role="dialog"]')) return;
      // Escribiendo en un campo, Escape es para el campo; sacar al usuario del espacio a media
      // frase sería justo lo contrario de conservar su trabajo.
      if (isTypingTarget(event.target)) return;
      setSpace('selector');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [space, openDocumentId]);

  return (
    <>
      {space === 'selector' && <SpaceSelector onOpen={openSpace} />}
      {visited.study && (
        <Suspense fallback={null}>
          <StudyWorkspace active={space === 'study'} onSwitchSpace={switchSpace} />
        </Suspense>
      )}
      {visited.system && (
        <Suspense fallback={null}>
          <SystemWorkspace active={space === 'system'} onSwitchSpace={switchSpace} />
        </Suspense>
      )}
      {visited.ai && (
        <Suspense fallback={null}>
          <AiWorkspace active={space === 'ai'} onSwitchSpace={switchSpace} />
        </Suspense>
      )}
      {openDocumentId && (
        <Suspense fallback={null}>
          <DocumentViewerModal documentId={openDocumentId} />
        </Suspense>
      )}
      <UpdateReadyBanner />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <ViewerProvider>
          <PomodoroProvider>
            <AppShell />
          </PomodoroProvider>
        </ViewerProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
