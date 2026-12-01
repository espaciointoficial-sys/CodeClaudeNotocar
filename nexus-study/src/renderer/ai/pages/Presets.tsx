import type { ReactNode } from 'react';
import type { AgentEffort, AgentEngine, AgentPermission, KeepAlive } from '@shared/types';
import { PageHeader } from '../../components/layout/PageHeader';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { CLAUDE_MODELS, EFFORTS, KEEP_ALIVES, PERMISSIONS, type AgentLevel, type Preset } from '../presets';
import { useOllamaStatus } from '../useOllamaStatus';
import styles from './Presets.module.css';

interface PresetsProps {
  active: boolean;
  presets: Preset[];
  activeId: string;
  onActivate: (id: string) => void;
  onChange: (id: string, change: Partial<Preset>) => void;
  onReset: (id: string) => void;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={styles.field}>
      {label}
      {children}
    </label>
  );
}

function LevelFields({ level, onChange, label }: { level: AgentLevel; onChange: (level: AgentLevel) => void; label: string }) {
  return (
    <>
      <Field label={`${label}: agente`}>
        <select className="select" value={level.engine} onChange={(event) => onChange({ ...level, engine: event.target.value as AgentEngine })}>
          <option value="claude">Claude</option>
          <option value="codex">Codex</option>
        </select>
      </Field>
      <Field label={`${label}: modelo`}>
        <select className="select" value={level.engine === 'claude' ? level.model : ''} disabled={level.engine !== 'claude'} onChange={(event) => onChange({ ...level, model: event.target.value })}>
          {level.engine === 'claude' ? CLAUDE_MODELS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>) : <option value="">El de tu configuración de Codex</option>}
        </select>
      </Field>
      <Field label={`${label}: esfuerzo`}>
        <select className="select" value={level.effort} onChange={(event) => onChange({ ...level, effort: event.target.value as AgentEffort })}>
          {EFFORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </Field>
    </>
  );
}

/** Modos de trabajo: eligen qué IA y con qué nivel se usa en agentes, chat local y orquestador. */
export function Presets({ active, presets, activeId, onActivate, onChange, onReset }: PresetsProps) {
  const { status } = useOllamaStatus(active);
  const preset = presets.find((item) => item.id === activeId) ?? presets[0]!;
  const set = (change: Partial<Preset>) => onChange(preset.id, change);

  return (
    <div>
      <PageHeader
        title="Modos de trabajo"
        description="Cada modo decide qué IA trabaja y con qué nivel. Elige el que encaje con lo que vas a hacer; se aplica a los agentes, al chat local y al orquestador."
        actions={<Button icon={<Icon name="rotate-ccw" size={14} />} onClick={() => onReset(preset.id)}>Restablecer «{preset.name}»</Button>}
      />
      <div className="page-body">
        <div className={styles.grid}>
          {presets.map((item) => (
            <button key={item.id} className={styles.preset} data-active={item.id === preset.id} onClick={() => onActivate(item.id)} aria-pressed={item.id === preset.id}>
              <span className={styles.presetIcon}><Icon name={item.icon} size={16} /></span>
              <strong>{item.name}</strong>
              <span>{item.description}</span>
            </button>
          ))}
        </div>

        <section className={styles.section}>
          <h2>Agente</h2>
          <p className={styles.hint}>Con quién hablas en Agentes y con qué permisos trabaja en tu carpeta.</p>
          <div className={styles.fields}>
            <LevelFields label="Conversación" level={preset.agent} onChange={(level) => set({ agent: { ...preset.agent, ...level } })} />
            <Field label="Permisos">
              <select className="select" value={preset.agent.permission} onChange={(event) => set({ agent: { ...preset.agent, permission: event.target.value as AgentPermission } })}>
                {PERMISSIONS.map((item) => <option key={item.value} value={item.value} title={item.hint}>{item.label}</option>)}
              </select>
            </Field>
          </div>
        </section>

        <section className={styles.section}>
          <h2>Chat local</h2>
          <p className={styles.hint}>Cómo responden los modelos de Ollama y cuánto tiempo se quedan en memoria.</p>
          <div className={styles.fields}>
            <Field label="Modelo preferido">
              <select className="select" value={preset.local.model} onChange={(event) => set({ local: { ...preset.local, model: event.target.value } })}>
                <option value="">El que tengas elegido</option>
                {status?.models.map((model) => <option key={model.name} value={model.name}>{model.name}</option>)}
              </select>
            </Field>
            <Field label={`Creatividad (temperatura ${preset.local.temperature.toFixed(1)})`}>
              <input type="range" min={0} max={1.5} step={0.1} value={preset.local.temperature} onChange={(event) => set({ local: { ...preset.local, temperature: Number(event.target.value) } })} />
            </Field>
            <Field label="Memoria del modelo">
              <select className="select" value={preset.local.keepAlive} onChange={(event) => set({ local: { ...preset.local, keepAlive: event.target.value as KeepAlive } })}>
                {KEEP_ALIVES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </Field>
          </div>
        </section>

        <section className={styles.section}>
          <h2>Orquestador</h2>
          <p className={styles.hint}>Quién planifica y une los resultados, quién ejecuta las subtareas y cuántas a la vez.</p>
          <div className={styles.fields}>
            <LevelFields label="Planifica" level={preset.orchestrator.planner} onChange={(planner) => set({ orchestrator: { ...preset.orchestrator, planner } })} />
            <LevelFields label="Ejecuta" level={preset.orchestrator.worker} onChange={(worker) => set({ orchestrator: { ...preset.orchestrator, worker } })} />
            <Field label="Subtareas a la vez">
              <select className="select" value={preset.orchestrator.concurrency} onChange={(event) => set({ orchestrator: { ...preset.orchestrator, concurrency: Number(event.target.value) } })}>
                {[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}</option>)}
              </select>
            </Field>
          </div>
        </section>

        <section className={styles.section}>
          <h2>Instrucciones del modo</h2>
          <p className={styles.hint}>Se añaden a las de cada agente y modelo local mientras este modo esté activo.</p>
          <textarea className="textarea" rows={4} value={preset.instructions} onChange={(event) => set({ instructions: event.target.value })} aria-label="Instrucciones del modo" />
        </section>
      </div>
    </div>
  );
}
