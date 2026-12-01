// Ejecución de un único mensaje a un agente, para el orquestador: lanza la petición, junta el texto
// según llega y se resuelve con el resultado. La suscripción se abre y se cierra con cada ejecución.
import type { AgentRequest } from '@shared/types';
import { errorText } from './format';

export interface AgentRunResult {
  text: string;
  costUsd: number | null;
  durationMs: number | null;
  error: string | null;
  aborted: boolean;
}

export function startAgentRun(
  request: AgentRequest,
  onUpdate?: (text: string, lastTool: string | null) => void,
): { requestId: string; done: Promise<AgentRunResult> } {
  const requestId = crypto.randomUUID();
  const done = new Promise<AgentRunResult>((resolve) => {
    const result: AgentRunResult = { text: '', costUsd: null, durationMs: null, error: null, aborted: false };
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(result);
    };
    const unsubscribe = window.api.agents.onEvent((event) => {
      if (event.requestId !== requestId) return;
      if (event.type === 'delta') {
        result.text += event.text;
        onUpdate?.(result.text, null);
      } else if (event.type === 'tool') {
        onUpdate?.(result.text, `${event.name}${event.detail ? ` · ${event.detail}` : ''}`);
      } else if (event.type === 'done') {
        if (!result.text && event.resultText) result.text = event.resultText;
        result.costUsd = event.costUsd;
        result.durationMs = event.durationMs;
        finish();
      } else if (event.type === 'error') {
        result.error = event.message;
        finish();
      } else if (event.type === 'aborted') {
        result.aborted = true;
        finish();
      }
    });
    window.api.agents.send(requestId, request).then(finish, (error: unknown) => {
      result.error = errorText(error, 'No se ha podido contactar con el agente.');
      finish();
    });
  });
  return { requestId, done };
}
