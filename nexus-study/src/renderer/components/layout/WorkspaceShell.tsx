import type { ReactNode } from 'react';
import styles from './WorkspaceShell.module.css';

interface WorkspaceShellProps {
  /** Falso cuando el usuario está en otro espacio: se oculta, pero no se desmonta. */
  active: boolean;
  sidebar: ReactNode;
  children: ReactNode;
}

/** Estructura compartida por Estudio, Sistema e IA, para que los tres se vean y se comporten igual. */
export function WorkspaceShell({ active, sidebar, children }: WorkspaceShellProps) {
  return (
    <div className={styles.shell} data-active={active}>
      {sidebar}
      <main className={styles.content}>{children}</main>
    </div>
  );
}
