// Formateo y pequeñas reglas propias del espacio IA. Separado de los componentes para que el
// refresco en caliente siga funcionando y para que las tres pantallas cuenten lo mismo igual.
import type { AgentWorkspace, ChatStats, OllamaModel } from '@shared/types';

const decimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('es-ES');

/**
 * Electron envuelve los errores del proceso principal en «Error invoking remote method 'canal':
 * Error: …». Al usuario solo le sirve la última parte, que es la que escribimos nosotros.
 */
export function errorText(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const clean = message.replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, '').trim();
  return clean || fallback;
}

export function formatSeconds(ms: number): string {
  return `${decimal.format(ms / 1000)} s`;
}

/** Ollama declara el contexto en tokens; 131072 se lee mejor como «128 K». */
export function formatContext(tokens: number): string {
  return tokens >= 1024 ? `${integer.format(Math.round(tokens / 1024))} K tokens` : `${integer.format(tokens)} tokens`;
}

/** Cargar un modelo ya en memoria tarda milisegundos; solo merece mención cuando se nota. */
const NOTABLE_LOAD_MS = 1000;

export function formatStats(stats: ChatStats): string[] {
  const parts: string[] = [];
  if (stats.tokensPerSecond != null) parts.push(`${decimal.format(stats.tokensPerSecond)} tokens/s`);
  if (stats.outputTokens != null) parts.push(`${integer.format(stats.outputTokens)} tokens`);
  if (stats.totalMs != null) parts.push(formatSeconds(stats.totalMs));
  if (stats.loadMs != null && stats.loadMs >= NOTABLE_LOAD_MS) parts.push(`carga del modelo ${formatSeconds(stats.loadMs)}`);
  return parts;
}

const CAPABILITY_LABELS: Record<string, string> = {
  completion: 'Texto',
  tools: 'Herramientas',
  vision: 'Visión',
  thinking: 'Razonamiento',
  embedding: 'Embeddings',
  insert: 'Completar código',
};

/** Las capacidades nuevas que Ollama añada se muestran con su nombre original en vez de perderse. */
export function capabilityLabel(capability: string): string {
  return CAPABILITY_LABELS[capability] ?? capability;
}

/**
 * Los modelos de embeddings no saben conversar. Las versiones antiguas de Ollama no informan de
 * capacidades, así que una lista vacía se trata como «probablemente sí» en vez de esconderlo.
 */
export function canChat(model: OllamaModel): boolean {
  return model.capabilities.length === 0 || model.capabilities.includes('completion');
}

export function hasThinking(model: OllamaModel | undefined): boolean {
  return model?.capabilities.includes('thinking') ?? false;
}

/** Iniciales para el monograma de cada asistente: «Claude Code» → «CC», «Antigravity» → «A». */
export function monogram(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();
}

/** Nombre corto de una carpeta de trabajo; la propia de Nexus se llama por su nombre. */
export function folderName(folder: string, workspace: AgentWorkspace | null): string {
  if (workspace && folder === workspace.defaultFolder) return 'Carpeta de Nexus';
  return folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
}
