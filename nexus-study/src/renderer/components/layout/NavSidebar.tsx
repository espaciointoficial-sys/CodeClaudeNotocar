import { memo, useSyncExternalStore, type ReactNode } from 'react';
import { Icon, type IconName } from '../ui/Icon';
import { SPACES, type SpaceId } from '../../spaces/spaces';
import styles from './NavSidebar.module.css';

export interface NavItem<K extends string> {
  key: K;
  label: string;
  icon: IconName;
  /** Punto luminoso: lo que hay detrás está en marcha. */
  live?: boolean;
}

export interface NavGroup<K extends string> {
  label: string;
  items: NavItem<K>[];
}

// ---- Estado contraído, compartido por los tres espacios ----
// Cada espacio monta su propia barra lateral, pero contraerla en uno debe contraerla en todos: si
// no, al cambiar de espacio la barra «saltaría». Un almacén mínimo con useSyncExternalStore lo
// mantiene en un solo sitio y lo guarda con la misma clave que ya usaba la aplicación.

const COLLAPSE_STORAGE_KEY = 'nexus.sidebarCollapsed';
const listeners = new Set<() => void>();

function readStoredCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let collapsedState = readStoredCollapsed();

function setCollapsed(next: boolean): void {
  collapsedState = next;
  try {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
  } catch {
    /* almacenamiento no disponible: la preferencia simplemente no persiste */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useCollapsed(): boolean {
  return useSyncExternalStore(subscribe, () => collapsedState);
}

// ---- Piezas ----

interface SpaceSwitcherProps {
  current: SpaceId;
  collapsed: boolean;
  onSwitch: (target: SpaceId | 'selector') => void;
}

const SpaceSwitcher = memo(function SpaceSwitcher({ current, collapsed, onSwitch }: SpaceSwitcherProps) {
  const side = collapsed ? 'right' : undefined;
  return (
    <div className={styles.switcher} role="group" aria-label="Espacios de trabajo">
      {SPACES.map((space) => (
        <button
          key={space.id}
          className={styles.switchButton}
          data-space={space.id}
          data-active={space.id === current}
          aria-label={`Ir al espacio ${space.label}`}
          aria-current={space.id === current ? 'true' : undefined}
          data-tooltip={space.label}
          data-tooltip-side={side}
          onClick={() => {
            if (space.id !== current) onSwitch(space.id);
          }}
        >
          <Icon name={space.icon} size={15} />
        </button>
      ))}
      <span className={styles.switchDivider} aria-hidden="true" />
      <button
        className={`${styles.switchButton} ${styles.switchHome}`}
        aria-label="Cambiar de espacio"
        data-tooltip="Cambiar de espacio"
        data-tooltip-side={side}
        onClick={() => onSwitch('selector')}
      >
        <Icon name="grid" size={15} />
      </button>
    </div>
  );
});

interface NavGroupListProps {
  group: NavGroup<string>;
  active: string;
  collapsed: boolean;
  showDivider: boolean;
  onSelect: (key: string) => void;
}

// memo: en Estudio la barra se repinta cada segundo mientras corre el Pomodoro. Los grupos son
// constantes, así que la lista solo se rehace cuando cambia la pantalla activa o se contrae.
const NavGroupList = memo(function NavGroupList({ group, active, collapsed, showDivider, onSelect }: NavGroupListProps) {
  return (
    <div className={styles.navGroup}>
      {collapsed ? (
        showDivider && <div className={styles.groupDivider} aria-hidden="true" />
      ) : (
        <span className={styles.groupLabel}>{group.label}</span>
      )}
      <ul className={styles.navList}>
        {group.items.map((item) => (
          <li key={item.key}>
            <button
              className={styles.navItem}
              data-active={active === item.key}
              aria-current={active === item.key ? 'page' : undefined}
              aria-label={item.live ? `${item.label}, activo` : item.label}
              data-tooltip={collapsed ? item.label : undefined}
              data-tooltip-side={collapsed ? 'right' : undefined}
              onClick={() => onSelect(item.key)}
            >
              <span className={styles.navIcon}>
                <Icon name={item.icon} size={17} />
              </span>
              {!collapsed && item.label}
              {item.live && <span className={styles.live} aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
});

interface SidebarActionProps {
  icon: IconName;
  label: string;
  collapsed: boolean;
  onClick: () => void;
  disabled?: boolean;
}

/** Botón secundario de la barra lateral, para acciones rápidas que no son navegación. */
export function SidebarAction({ icon, label, collapsed, onClick, disabled }: SidebarActionProps) {
  return (
    <button
      className={styles.action}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      data-tooltip={collapsed ? label : undefined}
      data-tooltip-side={collapsed ? 'right' : undefined}
    >
      <Icon name={icon} size={15} />
      {!collapsed && label}
    </button>
  );
}

/** Bloque con separador para contenido extra de la barra lateral (acciones, widgets). */
export function SidebarSection({ label, collapsed, children }: { label: string; collapsed: boolean; children: ReactNode }) {
  return (
    <div className={styles.section}>
      {!collapsed && <span className={styles.groupLabel}>{label}</span>}
      {children}
    </div>
  );
}

// ---- Barra lateral ----

interface NavSidebarProps<K extends string> {
  space: SpaceId;
  groups: NavGroup<K>[];
  active: K;
  onSelect: (key: K) => void;
  /** Ir a otro espacio directamente, o volver al selector con 'selector'. */
  onSwitchSpace: (target: SpaceId | 'selector') => void;
  /** Bloques bajo la navegación, dentro del área desplazable. */
  extra?: (collapsed: boolean) => ReactNode;
  /** Pie fijo de la barra, siempre visible. */
  footer?: (collapsed: boolean) => ReactNode;
}

/**
 * Barra lateral común a los tres espacios: marca, cambio rápido de espacio y navegación por
 * grupos. Cada espacio solo aporta sus grupos y, si los necesita, bloques extra y pie.
 */
export function NavSidebar<K extends string>({
  space,
  groups,
  active,
  onSelect,
  onSwitchSpace,
  extra,
  footer,
}: NavSidebarProps<K>) {
  const collapsed = useCollapsed();
  const meta = SPACES.find((item) => item.id === space);
  const select = onSelect as (key: string) => void;

  return (
    <nav className={styles.sidebar} data-collapsed={collapsed} aria-label={`Navegación de ${meta?.label ?? ''}`}>
      <div className={styles.brand}>
        <span className={styles.brandMark} aria-hidden="true">
          <Icon name={meta?.icon ?? 'book'} size={17} />
        </span>
        {!collapsed && (
          <span className={styles.brandText}>
            <span className={styles.brandName}>Nexus Study</span>
            <span className={styles.brandSpace}>{meta?.label}</span>
          </span>
        )}
        <button
          className={styles.collapseToggle}
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
          data-tooltip={collapsed ? 'Expandir' : undefined}
          data-tooltip-side={collapsed ? 'right' : undefined}
        >
          <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} size={14} />
        </button>
      </div>

      <SpaceSwitcher current={space} collapsed={collapsed} onSwitch={onSwitchSpace} />

      <div className={styles.navScroll}>
        {groups.map((group, index) => (
          <NavGroupList
            key={group.label}
            group={group}
            active={active}
            collapsed={collapsed}
            showDivider={index > 0}
            onSelect={select}
          />
        ))}
        {extra?.(collapsed)}
      </div>

      {footer && <div className={styles.footer}>{footer(collapsed)}</div>}
    </nav>
  );
}
