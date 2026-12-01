import { useCallback, useMemo, useState } from 'react';
import { NavSidebar, SidebarSection, type NavGroup } from '../components/layout/NavSidebar';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import type { SpaceId } from '../spaces/spaces';
import { Agents } from './pages/Agents';
import { Assistants } from './pages/Assistants';
import { Chat } from './pages/Chat';
import { Models } from './pages/Models';
import { Orchestrator } from './pages/Orchestrator';
import { Presets } from './pages/Presets';
import {
  BUILT_IN_PRESETS,
  mergePreset,
  readActivePresetId,
  readOverrides,
  writeActivePresetId,
  writeOverrides,
  type Preset,
} from './presets';
import styles from './Ai.module.css';

export type AiPage = 'agents' | 'orchestrator' | 'assistants' | 'chat' | 'models' | 'presets';

const NAV_GROUPS: NavGroup<AiPage>[] = [
  {
    label: 'Agentes',
    items: [
      { key: 'agents', label: 'Conversar', icon: 'message-circle' },
      { key: 'orchestrator', label: 'Orquestador', icon: 'grid' },
      { key: 'assistants', label: 'Aplicaciones', icon: 'external-link' },
    ],
  },
  {
    label: 'Modelos locales',
    items: [
      { key: 'chat', label: 'Chat local', icon: 'message-square' },
      { key: 'models', label: 'Modelos', icon: 'layers' },
    ],
  },
  {
    label: 'Configuración',
    items: [{ key: 'presets', label: 'Modos de trabajo', icon: 'sliders' }],
  },
];

const MODEL_STORAGE_KEY = 'nexus.ai.model';

function readStoredModel(): string {
  try {
    return localStorage.getItem(MODEL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Espacio IA. Igual que los demás, se oculta en vez de desmontarse al cambiar de espacio, y sus
 * pantallas se quedan montadas: una respuesta en curso sigue llegando aunque mires otra cosa.
 */
export function AiWorkspace({ active, onSwitchSpace }: { active: boolean; onSwitchSpace: (target: SpaceId | 'selector') => void }) {
  const [page, setPage] = useState<AiPage>('agents');
  const navigate = useCallback((next: AiPage) => setPage(next), []);

  // El modelo local elegido se comparte entre Modelos y el chat, así que vive aquí.
  const [model, setModel] = useState(readStoredModel);
  const selectModel = useCallback((next: string) => {
    setModel(next);
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, next);
    } catch {
      /* la preferencia simplemente no persiste */
    }
  }, []);

  const [newChatSignal, setNewChatSignal] = useState(0);
  const chatWith = useCallback(
    (next: string) => {
      selectModel(next);
      setNewChatSignal((value) => value + 1);
      setPage('chat');
    },
    [selectModel],
  );

  // ---- Modos de trabajo ----
  const [overrides, setOverrides] = useState(readOverrides);
  const [presetId, setPresetId] = useState(readActivePresetId);
  const presets = useMemo(() => BUILT_IN_PRESETS.map((preset) => mergePreset(preset, overrides[preset.id])), [overrides]);
  const preset = presets.find((item) => item.id === presetId) ?? presets[0]!;

  const activatePreset = useCallback(
    (id: string) => {
      setPresetId(id);
      writeActivePresetId(id);
      const chosen = presets.find((item) => item.id === id);
      if (chosen?.local.model) selectModel(chosen.local.model);
    },
    [presets, selectModel],
  );
  const changePreset = useCallback((id: string, change: Partial<Preset>) => {
    setOverrides((current) => {
      const next = { ...current, [id]: { ...current[id], ...change } };
      writeOverrides(next);
      return next;
    });
  }, []);
  const resetPreset = useCallback((id: string) => {
    setOverrides((current) => {
      const next = { ...current };
      delete next[id];
      writeOverrides(next);
      return next;
    });
  }, []);

  return (
    <WorkspaceShell
      active={active}
      sidebar={
        <NavSidebar
          space="ai"
          groups={NAV_GROUPS}
          active={page}
          onSelect={navigate}
          onSwitchSpace={onSwitchSpace}
          extra={(collapsed) =>
            collapsed ? null : (
              <SidebarSection label="Modo de trabajo" collapsed={collapsed}>
                <select className="select" value={preset.id} onChange={(event) => activatePreset(event.target.value)} aria-label="Modo de trabajo">
                  {presets.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </SidebarSection>
            )
          }
        />
      }
    >
      {/* Solo altura: cualquier display aquí ganaría al [hidden] del navegador y se verían todas. */}
      <div hidden={page !== 'agents'} className={styles.fill}>
        <Agents active={active && page === 'agents'} onNavigate={navigate} preset={preset} />
      </div>
      <div hidden={page !== 'orchestrator'}>
        <Orchestrator active={active && page === 'orchestrator'} preset={preset} />
      </div>
      <div hidden={page !== 'assistants'}>
        <Assistants active={active && page === 'assistants'} onNavigate={navigate} />
      </div>
      <div hidden={page !== 'chat'} className={styles.fill}>
        <Chat active={active && page === 'chat'} onNavigate={navigate} model={model} onModelChange={selectModel} newChatSignal={newChatSignal} preset={preset} />
      </div>
      <div hidden={page !== 'models'}>
        <Models active={active && page === 'models'} onNavigate={navigate} onChat={chatWith} />
      </div>
      <div hidden={page !== 'presets'}>
        <Presets active={active && page === 'presets'} presets={presets} activeId={preset.id} onActivate={activatePreset} onChange={changePreset} onReset={resetPreset} />
      </div>
    </WorkspaceShell>
  );
}
