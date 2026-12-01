import type { IconName } from '../components/ui/Icon';

/**
 * Los tres espacios de trabajo. Esta lista es la única fuente de verdad: el selector, el cambio
 * rápido de la barra lateral y los atajos de teclado salen de aquí, así que añadir un espacio es
 * añadir una entrada, no buscar dónde estaba escrito a mano.
 */
export type SpaceId = 'study' | 'system' | 'ai';

export interface SpaceMeta {
  id: SpaceId;
  label: string;
  icon: IconName;
  /** Tecla que lo abre desde el selector. */
  shortcut: string;
}

export const SPACES: SpaceMeta[] = [
  { id: 'study', label: 'Estudio', icon: 'graduation-cap', shortcut: '1' },
  { id: 'system', label: 'Sistema', icon: 'monitor', shortcut: '2' },
  { id: 'ai', label: 'IA', icon: 'sparkles', shortcut: '3' },
];
