import { useState } from 'react';
import type { OllamaModel, OllamaRunningModel } from '@shared/types';
import type { AiPage } from '../AiWorkspace';
import { PageHeader } from '../../components/layout/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Icon } from '../../components/ui/Icon';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../contexts/ToastContext';
import { formatFileSize, pluralize } from '../../lib/format';
import { canChat, capabilityLabel, errorText, formatContext } from '../format';
import { OllamaOffline } from '../OllamaOffline';
import { useOllamaStatus } from '../useOllamaStatus';
import styles from '../Ai.module.css';

/** Lo bastante a menudo para ver un modelo cargarse o liberarse sin pulsar nada. */
const POLL_MS = 5000;

interface ModelsProps {
  active: boolean;
  onNavigate: (page: AiPage) => void;
  /** Abre una conversación nueva con ese modelo ya elegido. */
  onChat: (model: string) => void;
}

/** Modelos de Ollama instalados en este equipo y los que están ocupando memoria ahora mismo. */
export function Models({ active, onChat }: ModelsProps) {
  const { showToast } = useToast();
  const { status, checking, refresh } = useOllamaStatus(active, { pollMs: POLL_MS });
  const [unloading, setUnloading] = useState<string | null>(null);

  const unload = (name: string) => {
    setUnloading(name);
    window.api.ai
      .unloadModel(name)
      .then(() => {
        showToast(`${name} ya no ocupa memoria.`, 'success');
        refresh();
      })
      .catch((error: unknown) => showToast(errorText(error, `No se ha podido liberar ${name}.`), 'error'))
      .finally(() => setUnloading(null));
  };

  const running = new Map((status?.running ?? []).map((item) => [item.name, item]));
  // Los cargados primero, que son los que cuestan memoria ahora; el resto por nombre.
  const models = [...(status?.models ?? [])].sort(
    (a, b) => Number(running.has(b.name)) - Number(running.has(a.name)) || a.name.localeCompare(b.name),
  );

  return (
    <>
      <PageHeader
        title="Modelos"
        description="Los modelos de Ollama instalados en este equipo y los que están cargados en memoria."
        actions={
          <Button icon={<Icon name="refresh" size={15} />} loading={checking} onClick={refresh}>
            Actualizar
          </Button>
        }
      />
      <div className="page-body">
        {status === null ? (
          <Spinner label="Consultando Ollama…" />
        ) : !status.reachable ? (
          <div className={styles.offlineCard}>
            <OllamaOffline onRetry={refresh} retrying={checking} />
          </div>
        ) : (
          <>
            <Summary models={status.models} running={status.running} version={status.version} />

            {models.length === 0 ? (
              <div className={styles.offlineCard}>
                <EmptyState
                  icon="layers"
                  title="Todavía no hay modelos"
                  description="Ollama está en marcha pero no tiene ningún modelo. Instala uno desde una terminal con «ollama pull nombre», por ejemplo «ollama pull llama3.2», y aparecerá aquí en unos segundos."
                />
              </div>
            ) : (
              <section className={styles.section} aria-labelledby="ai-models">
                <div className={styles.sectionHead}>
                  <h2 id="ai-models">Instalados</h2>
                  <span className={styles.sectionCount}>{models.length}</span>
                </div>
                <div className={styles.grid}>
                  {models.map((model) => (
                    <ModelCard
                      key={model.name}
                      model={model}
                      running={running.get(model.name)}
                      unloading={unloading === model.name}
                      onChat={onChat}
                      onUnload={unload}
                    />
                  ))}
                </div>
              </section>
            )}

            <p className={styles.footNote}>
              Para instalar o borrar modelos usa Ollama: <code>ollama pull nombre</code> y <code>ollama rm nombre</code>.
              Nexus solo los lista, los usa en el chat local y puede sacarlos de la memoria.
            </p>
          </>
        )}
      </div>
    </>
  );
}

function Summary({
  models,
  running,
  version,
}: {
  models: OllamaModel[];
  running: OllamaRunningModel[];
  version: string | null;
}) {
  const diskBytes = models.reduce((total, model) => total + model.sizeBytes, 0);
  const memoryBytes = running.reduce((total, model) => total + model.sizeBytes, 0);
  const vramBytes = running.reduce((total, model) => total + model.vramBytes, 0);

  return (
    <div className={styles.summary}>
      <div className={styles.stat}>
        <span className={styles.statLabel}>Ollama</span>
        <span className={styles.statValue}>
          <span className={styles.dot} data-state="on" aria-hidden="true" />
          En marcha
        </span>
        <span className={styles.statCaption}>{version ? `Versión ${version}` : 'Versión desconocida'}</span>
      </div>
      <div className={styles.stat}>
        <span className={styles.statLabel}>Instalados</span>
        <span className={styles.statValue}>{models.length}</span>
        <span className={styles.statCaption}>{pluralize(models.length, 'modelo', 'modelos')}</span>
      </div>
      <div className={styles.stat}>
        <span className={styles.statLabel}>Espacio en disco</span>
        <span className={styles.statValue}>{formatFileSize(diskBytes)}</span>
        <span className={styles.statCaption}>entre todos los modelos</span>
      </div>
      <div className={styles.stat}>
        <span className={styles.statLabel}>En memoria</span>
        <span className={styles.statValue}>{running.length}</span>
        <span className={styles.statCaption}>
          {running.length === 0
            ? 'Ninguno cargado ahora'
            : `${formatFileSize(memoryBytes)} · ${formatFileSize(vramBytes)} en la gráfica`}
        </span>
      </div>
    </div>
  );
}

/** Dónde vive un modelo cargado: entero en la gráfica, repartido o solo en la memoria del sistema. */
function memoryText(running: OllamaRunningModel): string {
  if (running.vramBytes <= 0) return `Ocupa ${formatFileSize(running.sizeBytes)} en la memoria del sistema.`;
  if (running.vramBytes < running.sizeBytes) {
    return `Ocupa ${formatFileSize(running.vramBytes)} en la gráfica y ${formatFileSize(running.sizeBytes - running.vramBytes)} en la memoria del sistema.`;
  }
  return `Ocupa ${formatFileSize(running.vramBytes)} en la gráfica.`;
}

interface ModelCardProps {
  model: OllamaModel;
  running: OllamaRunningModel | undefined;
  unloading: boolean;
  onChat: (model: string) => void;
  onUnload: (model: string) => void;
}

function ModelCard({ model, running, unloading, onChat, onUnload }: ModelCardProps) {
  const chat = canChat(model);
  return (
    <article className={styles.card} data-loaded={running !== undefined}>
      <div className={styles.cardHead}>
        <span className={styles.cardIcon} aria-hidden="true">
          <Icon name="layers" size={16} />
        </span>
        <div className={styles.cardTitles}>
          <h3 className={styles.modelName} title={model.name}>
            {model.name}
          </h3>
          <span className={styles.cardSub}>{model.family ? `Familia ${model.family}` : 'Familia desconocida'}</span>
        </div>
        {running && <Badge tone="success">En memoria</Badge>}
      </div>

      <dl className={styles.specs}>
        <div>
          <dt>Parámetros</dt>
          <dd>{model.parameterSize ?? '—'}</dd>
        </div>
        <div>
          <dt>Cuantización</dt>
          <dd>{model.quantization ?? '—'}</dd>
        </div>
        <div>
          <dt>En disco</dt>
          <dd>{formatFileSize(model.sizeBytes)}</dd>
        </div>
        <div>
          <dt>Contexto</dt>
          <dd>{model.contextLength ? formatContext(model.contextLength) : '—'}</dd>
        </div>
      </dl>

      {model.capabilities.length > 0 && (
        <div className={styles.badges} aria-label="Capacidades">
          {model.capabilities.map((capability) => (
            <Badge key={capability} tone={capability === 'completion' ? 'neutral' : 'accent'}>
              {capabilityLabel(capability)}
            </Badge>
          ))}
        </div>
      )}

      {running && (
        <p className={styles.memoryLine}>
          <Icon name="zap" size={13} />
          {memoryText(running)}
        </p>
      )}

      <div className={styles.cardFoot}>
        {chat ? (
          <Button variant="primary" size="sm" icon={<Icon name="message-square" size={14} />} onClick={() => onChat(model.name)}>
            Chatear
          </Button>
        ) : (
          <p className={styles.hint}>Este modelo genera embeddings para otras aplicaciones; no sirve para conversar.</p>
        )}
        {running && (
          <Button size="sm" variant="ghost" icon={<Icon name="x" size={14} />} loading={unloading} onClick={() => onUnload(model.name)}>
            Liberar memoria
          </Button>
        )}
      </div>
    </article>
  );
}
