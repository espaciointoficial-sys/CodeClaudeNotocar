import { useEffect, useState } from 'react';
import type { FocusBlockStatus } from '@shared/types';

/** Estado del bloqueo de distracciones en vivo, lo active quien lo active (la pantalla o el Pomodoro). */
export function useFocusStatus(): FocusBlockStatus {
  const [status, setStatus] = useState<FocusBlockStatus>({ active: false });

  useEffect(() => {
    const refresh = () => void window.api.focus.status().then(setStatus, () => undefined);
    refresh();
    return window.api.focus.onEvent(refresh);
  }, []);

  return status;
}
