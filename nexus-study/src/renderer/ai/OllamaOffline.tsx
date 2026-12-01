import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { useToast } from '../contexts/ToastContext';
import { errorText } from './format';
import styles from './Ai.module.css';

/** Identificador de la aplicación de Ollama en la lista fija de asistentes del proceso principal. */
const OLLAMA_APP_ID = 'ollama-app';

interface OllamaOfflineProps {
  onRetry: () => void;
  retrying: boolean;
  compact?: boolean;
}

/** Lo que ven el chat y Modelos cuando Ollama no contesta, con las dos salidas posibles. */
export function OllamaOffline({ onRetry, retrying, compact }: OllamaOfflineProps) {
  const { showToast } = useToast();
  const [opening, setOpening] = useState(false);

  const open = () => {
    setOpening(true);
    window.api.ai
      .launchAssistant(OLLAMA_APP_ID)
      // Al abrirse tarda unos segundos en aceptar conexiones; la pantalla vuelve a mirar sola.
      .then((opened) => opened && showToast('Abriendo Ollama…'))
      .catch((error: unknown) => showToast(errorText(error, 'No se ha podido abrir Ollama.'), 'error'))
      .finally(() => setOpening(false));
  };

  return (
    <EmptyState
      icon="cpu"
      compact={compact}
      title="Ollama no responde"
      description="Nexus habla con Ollama dentro de este equipo, pero ahora mismo no contesta. Puede que no esté abierto o que no esté instalado; si no lo tienes, se descarga gratis desde ollama.com."
      action={
        <div className={styles.actionsRow}>
          <Button variant="primary" icon={<Icon name="external-link" size={15} />} loading={opening} onClick={open}>
            Abrir Ollama
          </Button>
          <Button icon={<Icon name="refresh" size={15} />} loading={retrying} onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      }
    />
  );
}
