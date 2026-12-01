// Modos de trabajo: qué IA usar y con qué nivel según lo que vayas a hacer.
//
// Un modo fija a la vez el agente (motor, modelo, esfuerzo y permisos), el chat local
// (temperatura, cuánto se queda el modelo en memoria, razonamiento) y el orquestador
// (quién planifica, quién ejecuta y cuántos a la vez). Los modos de serie se pueden ajustar; lo
// que cambia el usuario se guarda aparte, así que «Restablecer» siempre vuelve al original.
import type { AgentEffort, AgentEngine, AgentPermission, KeepAlive } from '@shared/types';
import type { IconName } from '../components/ui/Icon';

export interface AgentLevel {
  engine: AgentEngine;
  /** Alias del modelo («sonnet», «opus»…); vacío = el de la configuración del propio agente. */
  model: string;
  effort: AgentEffort;
}

export interface Preset {
  id: string;
  name: string;
  icon: IconName;
  description: string;
  agent: AgentLevel & { permission: AgentPermission };
  local: {
    /** Modelo de Ollama preferido; vacío = el que ya esté elegido. */
    model: string;
    temperature: number;
    keepAlive: KeepAlive;
    think: boolean;
  };
  orchestrator: { planner: AgentLevel; worker: AgentLevel; concurrency: number };
  /** Instrucciones que se añaden a las del agente y del modelo local en este modo. */
  instructions: string;
}

export const BUILT_IN_PRESETS: Preset[] = [
  {
    id: 'study',
    name: 'Estudio',
    icon: 'graduation-cap',
    description: 'Explicaciones claras, ejemplos y preguntas de repaso. Sin tocar archivos.',
    agent: { engine: 'claude', model: 'sonnet', effort: 'medium', permission: 'read' },
    local: { model: '', temperature: 0.5, keepAlive: '5m', think: true },
    orchestrator: {
      planner: { engine: 'claude', model: 'sonnet', effort: 'medium' },
      worker: { engine: 'claude', model: 'haiku', effort: 'low' },
      concurrency: 2,
    },
    instructions:
      'Actúa como un tutor paciente. Responde en español, explica paso a paso, usa ejemplos concretos y, cuando tenga sentido, termina con una o dos preguntas para comprobar que se ha entendido.',
  },
  {
    id: 'code',
    name: 'Código',
    icon: 'terminal',
    description: 'Programar y revisar proyectos. Puede editar archivos de la carpeta elegida.',
    agent: { engine: 'claude', model: 'opus', effort: 'high', permission: 'edit' },
    local: { model: '', temperature: 0.2, keepAlive: '30m', think: false },
    orchestrator: {
      planner: { engine: 'claude', model: 'opus', effort: 'high' },
      worker: { engine: 'claude', model: 'sonnet', effort: 'medium' },
      concurrency: 2,
    },
    instructions:
      'Eres un ingeniero de software. Sé conciso, explica los cambios en una frase, da código completo y funcional y avisa de cualquier riesgo antes de tocar nada.',
  },
  {
    id: 'research',
    name: 'Investigación',
    icon: 'search',
    description: 'Analizar a fondo, contrastar fuentes y razonar con calma.',
    agent: { engine: 'claude', model: 'opus', effort: 'high', permission: 'read' },
    local: { model: '', temperature: 0.3, keepAlive: '5m', think: true },
    orchestrator: {
      planner: { engine: 'claude', model: 'opus', effort: 'high' },
      worker: { engine: 'claude', model: 'sonnet', effort: 'high' },
      concurrency: 3,
    },
    instructions:
      'Investiga con rigor: distingue hechos de suposiciones, indica de dónde sale cada dato importante y señala lo que no se puede confirmar.',
  },
  {
    id: 'writing',
    name: 'Escritura',
    icon: 'edit',
    description: 'Redactar, resumir y corregir textos con buen estilo.',
    agent: { engine: 'claude', model: 'sonnet', effort: 'medium', permission: 'read' },
    local: { model: '', temperature: 0.8, keepAlive: '5m', think: false },
    orchestrator: {
      planner: { engine: 'claude', model: 'sonnet', effort: 'medium' },
      worker: { engine: 'claude', model: 'sonnet', effort: 'low' },
      concurrency: 2,
    },
    instructions: 'Escribe en un español claro y natural. Cuida el ritmo, evita la paja y respeta el tono que se pida.',
  },
  {
    id: 'quick',
    name: 'Rápido',
    icon: 'zap',
    description: 'Respuestas cortas gastando lo mínimo. Libera la memoria al terminar.',
    agent: { engine: 'claude', model: 'haiku', effort: 'low', permission: 'read' },
    local: { model: '', temperature: 0.4, keepAlive: 'unload', think: false },
    orchestrator: {
      planner: { engine: 'claude', model: 'haiku', effort: 'low' },
      worker: { engine: 'claude', model: 'haiku', effort: 'low' },
      concurrency: 1,
    },
    instructions: 'Responde de forma breve y directa.',
  },
];

export const CLAUDE_MODELS = [
  { value: 'haiku', label: 'Haiku · rápido y económico' },
  { value: 'sonnet', label: 'Sonnet · equilibrado' },
  { value: 'opus', label: 'Opus · el más capaz' },
  { value: 'fable', label: 'Fable' },
  { value: '', label: 'El de tu configuración' },
];

export const EFFORTS: { value: AgentEffort; label: string }[] = [
  { value: 'low', label: 'Bajo' },
  { value: 'medium', label: 'Medio' },
  { value: 'high', label: 'Alto' },
  { value: 'xhigh', label: 'Muy alto' },
  { value: 'max', label: 'Máximo' },
];

export const PERMISSIONS: { value: AgentPermission; label: string; hint: string }[] = [
  { value: 'read', label: 'Solo leer', hint: 'Lee y planifica; no cambia nada.' },
  { value: 'edit', label: 'Editar archivos', hint: 'Puede modificar archivos de la carpeta de trabajo.' },
  { value: 'auto', label: 'Automático', hint: 'El propio agente decide qué es seguro ejecutar.' },
];

export const KEEP_ALIVES: { value: KeepAlive; label: string }[] = [
  { value: 'unload', label: 'Liberar al terminar cada respuesta' },
  { value: '5m', label: 'Mantener 5 minutos' },
  { value: '30m', label: 'Mantener 30 minutos' },
  { value: 'forever', label: 'Mantener hasta liberarlo a mano' },
];

export function labelOf<T extends string>(list: { value: T; label: string }[], value: T): string {
  return list.find((item) => item.value === value)?.label ?? value;
}

// ---- Persistencia ----

const OVERRIDES_KEY = 'nexus.ai.presets';
const ACTIVE_KEY = 'nexus.ai.preset';

type Overrides = Record<string, Partial<Preset>>;

export function readOverrides(): Overrides {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OVERRIDES_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Overrides) : {};
  } catch {
    return {};
  }
}

export function writeOverrides(overrides: Overrides): void {
  try {
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    /* almacenamiento no disponible: el cambio dura hasta cerrar la aplicación */
  }
}

/** Los cambios del usuario sobre el modo original, campo a campo para no perder lo que no tocó. */
export function mergePreset(base: Preset, override: Partial<Preset> | undefined): Preset {
  if (!override) return base;
  return {
    ...base,
    instructions: override.instructions ?? base.instructions,
    agent: { ...base.agent, ...override.agent },
    local: { ...base.local, ...override.local },
    orchestrator: {
      planner: { ...base.orchestrator.planner, ...override.orchestrator?.planner },
      worker: { ...base.orchestrator.worker, ...override.orchestrator?.worker },
      concurrency: override.orchestrator?.concurrency ?? base.orchestrator.concurrency,
    },
  };
}

export function readActivePresetId(): string {
  try {
    const stored = localStorage.getItem(ACTIVE_KEY);
    return BUILT_IN_PRESETS.some((preset) => preset.id === stored) ? (stored as string) : 'study';
  } catch {
    return 'study';
  }
}

export function writeActivePresetId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    /* la elección se mantiene hasta cerrar la aplicación */
  }
}
