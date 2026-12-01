import { useEffect, useState } from 'react';
import type { AssistantInfo, OllamaStatus } from '@shared/types';
import type { AiPage } from '../AiWorkspace';
import { PageHeader } from '../../components/layout/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Icon } from '../../components/ui/Icon';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../contexts/ToastContext';
import { pluralize } from '../../lib/format';
import { errorText, monogram } from '../format';
import { useOllamaStatus } from '../useOllamaStatus';
import styles from '../Ai.module.css';

interface AssistantsProps {
  active: boolean;
  onNavigate: (page: AiPage) => void;
}

/**
 * Aplicaciones de IA instaladas en el equipo. Nexus solo comprueba si están y las abre: la
 * conversación ocurre dentro de cada una, con su cuenta y sus servidores.
 */
export function Assistants({ active, onNavigate }: AssistantsProps) {
  const { showToast } = useToast();
  const [assistants, setAssistants] = useState<AssistantInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [searching, setSearching] = useState(false);
  const [launching, setLaunching] = useState<string | null>(null);
  const ollama = useOllamaStatus(active, { retryMs: 5000 });

  // Se vuelve a detectar cada vez que se entra en la pantalla, por si se acaba de instalar algo.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    window.api.ai.assistants().then(
      (list) => {
        if (cancelled) return;
        setAssistants(list);
        setFailed(false);
        setSearching(false);
      },
      () => {
        if (cancelled) return;
        setFailed(true);
        setSearching(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [active, reloadToken]);

  const launch = (assistant: AssistantInfo) => {
    setLaunching(assistant.id);
    window.api.ai
      .launchAssistant(assistant.id)
      // false = el usuario canceló la elección de carpeta: no hay nada que contar.
      .then((opened) => opened && showToast(`Abriendo ${assistant.name}…`))
      .catch((error: unknown) => showToast(errorText(error, `No se ha podido abrir ${assistant.name}.`), 'error'))
      .finally(() => setLaunching(null));
  };

  const searchAgain = () => {
    setSearching(true);
    setReloadToken((value) => value + 1);
  };

  const installed = assistants?.filter((assistant) => assistant.installed) ?? [];
  const missing = assistants?.filter((assistant) => !assistant.installed) ?? [];

  return (
    <>
      <PageHeader
        title="Asistentes"
        description="Las aplicaciones de IA de este equipo, a un clic. Cada una se abre por su cuenta."
        actions={
          <Button icon={<Icon name="refresh" size={15} />} loading={searching} onClick={searchAgain}>
            Volver a buscar
          </Button>
        }
      />
      <div className="page-body">
        <div className={styles.notice} role="note">
          <Icon name="shield" size={16} />
          <p>
            <strong>Cada aplicación usa su propia cuenta y sus propios servidores.</strong> Nexus solo las abre: no lee
            sus datos ni envía nada en tu nombre.
          </p>
        </div>

        {assistants === null ? (
          failed ? (
            <EmptyState
              icon="alert-triangle"
              title="No se han podido buscar los asistentes"
              description="La comprobación ha fallado. Vuelve a intentarlo dentro de un momento."
              action={
                <Button icon={<Icon name="refresh" size={15} />} loading={searching} onClick={searchAgain}>
                  Reintentar
                </Button>
              }
            />
          ) : (
            <Spinner label="Buscando asistentes instalados…" />
          )
        ) : (
          <>
            {installed.length > 0 && (
              <section className={styles.section} aria-labelledby="ai-installed">
                <div className={styles.sectionHead}>
                  <h2 id="ai-installed">Instalados</h2>
                  <span className={styles.sectionCount}>{installed.length}</span>
                </div>
                <div className={styles.grid}>
                  {installed.map((assistant) => (
                    <AssistantCard
                      key={assistant.id}
                      assistant={assistant}
                      launching={launching === assistant.id}
                      onLaunch={launch}
                    />
                  ))}
                </div>
              </section>
            )}

            {missing.length > 0 && (
              <section className={styles.section} aria-labelledby="ai-missing">
                <div className={styles.sectionHead}>
                  <h2 id="ai-missing">No encontrados en este equipo</h2>
                  <span className={styles.sectionCount}>{missing.length}</span>
                  <span className={styles.sectionHint}>Cuando instales alguno, aparecerá arriba listo para abrir.</span>
                </div>
                <div className={styles.grid}>
                  {missing.map((assistant) => (
                    <AssistantCard key={assistant.id} assistant={assistant} launching={false} onLaunch={launch} />
                  ))}
                </div>
              </section>
            )}

            {assistants.length === 0 && (
              <EmptyState icon="bot" title="Sin asistentes conocidos" description="No hay ningún asistente en la lista." />
            )}
          </>
        )}

        <section className={styles.section} aria-labelledby="ai-local">
          <div className={styles.sectionHead}>
            <h2 id="ai-local">Modelos locales</h2>
          </div>
          <LocalModelsCard status={ollama.status} onNavigate={onNavigate} />
        </section>
      </div>
    </>
  );
}

interface AssistantCardProps {
  assistant: AssistantInfo;
  launching: boolean;
  onLaunch: (assistant: AssistantInfo) => void;
}

function AssistantCard({ assistant, launching, onLaunch }: AssistantCardProps) {
  const terminal = assistant.launch === 'terminal';
  return (
    <article className={styles.card} data-installed={assistant.installed}>
      <div className={styles.cardHead}>
        <span className={styles.monogram} aria-hidden="true">
          {monogram(assistant.name)}
        </span>
        <div className={styles.cardTitles}>
          <h3 className={styles.cardTitle}>{assistant.name}</h3>
          <span className={styles.cardSub}>{assistant.vendor}</span>
        </div>
      </div>

      <p className={styles.description}>{assistant.description}</p>

      <div className={styles.badges}>
        {assistant.runs === 'cloud' ? <Badge>En la nube</Badge> : <Badge tone="accent">En este equipo</Badge>}
        {assistant.installed ? (
          <Badge tone="success">
            <Icon name="check-circle" size={12} />
            Instalado
          </Badge>
        ) : (
          <Badge>No instalado</Badge>
        )}
        {terminal && <Badge>Terminal</Badge>}
      </div>

      <div className={styles.cardFoot}>
        {assistant.installed ? (
          <Button
            variant="primary"
            size="sm"
            icon={<Icon name={terminal ? 'folder' : 'external-link'} size={14} />}
            loading={launching}
            onClick={() => onLaunch(assistant)}
          >
            {terminal ? 'Abrir en una carpeta…' : 'Abrir'}
          </Button>
        ) : (
          <p className={styles.hint}>
            {terminal
              ? 'No se encuentra su comando en este equipo. Instálalo y pulsa «Volver a buscar».'
              : 'No se encuentra en este equipo. Instálala y pulsa «Volver a buscar».'}
          </p>
        )}
      </div>
    </article>
  );
}

function LocalModelsCard({ status, onNavigate }: { status: OllamaStatus | null; onNavigate: (page: AiPage) => void }) {
  const state = status === null ? 'unknown' : status.reachable ? 'on' : 'off';
  const count = status?.models.length ?? 0;
  const summary =
    status === null
      ? 'Comprobando Ollama…'
      : status.reachable
        ? `Ollama${status.version ? ` ${status.version}` : ''} en marcha · ${count} ${pluralize(count, 'modelo instalado', 'modelos instalados')}`
        : 'Ollama no responde ahora mismo';

  return (
    <div className={styles.local}>
      <span className={styles.localIcon} aria-hidden="true">
        <Icon name="cpu" size={22} />
      </span>
      <div className={styles.localText}>
        <h3>Chatea con modelos que se ejecutan en tu ordenador</h3>
        <p>Con Ollama, las conversaciones se procesan en este equipo y no salen de él. No hace falta cuenta.</p>
        <span className={styles.statusLine} role="status">
          <span className={styles.dot} data-state={state} aria-hidden="true" />
          {summary}
        </span>
      </div>
      <div className={styles.localActions}>
        <Button variant="primary" icon={<Icon name="message-square" size={15} />} onClick={() => onNavigate('chat')}>
          Abrir el chat local
        </Button>
        <Button variant="ghost" icon={<Icon name="layers" size={15} />} onClick={() => onNavigate('models')}>
          Ver modelos
        </Button>
      </div>
    </div>
  );
}
