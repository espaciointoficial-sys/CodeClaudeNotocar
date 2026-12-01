import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { OllamaStatus } from '@shared/types';

/** Lo que se muestra cuando ni siquiera se ha podido preguntar: para el usuario es lo mismo. */
const UNREACHABLE: OllamaStatus = { reachable: false, version: null, models: [], running: [] };

function subscribeVisibility(callback: () => void): () => void {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
}

/** Si la ventana está minimizada o en otro escritorio, nadie está mirando: no se consulta nada. */
function useWindowVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => document.visibilityState === 'visible');
}

interface Options {
  /** Cada cuánto volver a preguntar mientras la pantalla está a la vista. */
  pollMs?: number;
  /** Ritmo cuando Ollama no responde, para notar sin pulsar nada que ya se ha abierto. */
  retryMs?: number;
}

/**
 * Estado de Ollama para una pantalla. Solo consulta mientras `active` es verdadero y la ventana se
 * ve; en cuanto deja de serlo, el efecto limpia su intervalo y el coste vuelve a cero.
 */
export function useOllamaStatus(active: boolean, { pollMs, retryMs }: Options = {}) {
  const visible = useWindowVisible();
  const [status, setStatus] = useState<OllamaStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [token, setToken] = useState(0);

  const intervalMs = status && !status.reachable ? (retryMs ?? pollMs) : pollMs;

  useEffect(() => {
    if (!active || !visible) return;
    let cancelled = false;
    const load = () => {
      window.api.ai
        .ollamaStatus()
        .catch(() => UNREACHABLE)
        .then((next) => {
          if (cancelled) return;
          setStatus(next);
          setChecking(false);
        });
    };
    load();
    if (!intervalMs) {
      return () => {
        cancelled = true;
      };
    }
    const id = setInterval(load, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [active, visible, intervalMs, token]);

  /** Consulta ahora mismo; `checking` queda activo hasta que llega la respuesta. */
  const refresh = useCallback(() => {
    setChecking(true);
    setToken((value) => value + 1);
  }, []);

  return { status, checking, refresh };
}
