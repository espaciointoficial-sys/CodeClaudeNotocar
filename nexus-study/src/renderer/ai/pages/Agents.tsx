import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AgentCapabilities, AgentEngine, AgentEngineInfo, AgentWorkspace } from '@shared/types';
import type { AiPage } from '../AiWorkspace';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../contexts/ToastContext';
import { formatRelativeDay } from '../../lib/format';
import { folderName, formatSeconds } from '../format';
import { CLAUDE_MODELS, EFFORTS, PERMISSIONS, labelOf, type Preset } from '../presets';
import { pendingAgentReply, useAgentConversations, type AgentConversation, type AgentMessage } from '../useAgentConversations';
import { MessageContent, Waiting } from './Chat';
import cs from './Chat.module.css';
import styles from './Agents.module.css';

const STICK_THRESHOLD_PX = 80;
const ENGINE_NAMES: Record<AgentEngine, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
const MAX_SLASH_SUGGESTIONS = 8;
const usd = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });


// memo: solo se repinta la respuesta que está llegando; el resto del hilo conserva su identidad.
const AgentReply = memo(function AgentReply({ message, onCopy }: { message: AgentMessage; onCopy: (text: string) => void }) {
  const inProgress = message.requestId !== undefined;
  const tools = message.tools ?? [];
  const lastTool = tools.at(-1);
  return (
    <article className={cs.assistant}>
      <span className={cs.avatar} aria-hidden="true">
        <Icon name="bot" size={14} />
      </span>
      <div className={cs.body}>
        {message.model && <span className={cs.modelTag}>{message.model}</span>}
        {tools.length > 0 && (
          <details className={styles.activity}>
            <summary>
              {tools.length} {tools.length === 1 ? 'acción' : 'acciones'} del agente
            </summary>
            <ul>
              {tools.map((tool, index) => (
                <li key={index}>
                  <span className={styles.toolName}>{tool.name}</span>
                  <span className={styles.toolDetail}>{tool.detail}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {inProgress && !message.content && message.startedAt !== undefined && (
          lastTool ? (
            <p className={styles.liveTool} role="status">
              <span className={cs.spinner} aria-hidden="true" />
              {lastTool.name}
              {lastTool.detail ? ` · ${lastTool.detail}` : ''}
            </p>
          ) : (
            <Waiting startedAt={message.startedAt} />
          )
        )}
        {message.content && <MessageContent text={message.content} onCopy={onCopy} />}
        {message.error && (
          <p className={cs.error} role="alert">
            <Icon name="alert-triangle" size={14} />
            {message.error}
          </p>
        )}
        {!inProgress && (message.content || message.stopped) && (
          <footer className={cs.meta}>
            {message.stopped && <span>Respuesta detenida</span>}
            {message.costUsd != null && <span>{usd.format(message.costUsd)} de uso</span>}
            {message.durationMs != null && <span>{formatSeconds(message.durationMs)}</span>}
            {message.outputTokens != null && <span>{message.outputTokens} tokens</span>}
            {message.content && (
              <button className={cs.iconButton} onClick={() => onCopy(message.content)} aria-label="Copiar la respuesta">
                <Icon name="copy" size={12} />
                Copiar
              </button>
            )}
          </footer>
        )}
        {message.notices && message.notices.length > 0 && (
          <p className={styles.notice}>Avisos del agente: {message.notices.join(' · ')}</p>
        )}
      </div>
    </article>
  );
});

function ChipList({ items }: { items: { key: string; label: string; failed?: boolean }[] }) {
  return (
    <div className={styles.chips}>
      {items.map((item) => (
        <span key={item.key} className={styles.chip} data-state={item.failed ? 'failed' : undefined}>
          {item.label}
        </span>
      ))}
    </div>
  );
}

/** Lo que el agente cargó la última vez: los mismos plugins, skills y MCP que usa en su aplicación. */
function CapabilitiesModal({ engine, capabilities, onClose }: { engine: AgentEngine; capabilities: AgentCapabilities | null; onClose: () => void }) {
  const [filter, setFilter] = useState('');
  const match = (text: string) => text.toLowerCase().includes(filter.trim().toLowerCase());
  return (
    <Modal title={`Lo que ${ENGINE_NAMES[engine]} tiene cargado`} onClose={onClose} width={680}>
      {!capabilities ? (
        <p className={cs.historyEmpty}>
          {engine === 'claude'
            ? 'Aparecerá en cuanto envíes el primer mensaje: Claude informa de sus plugins, skills y servidores MCP al empezar cada conversación.'
            : `${ENGINE_NAMES[engine]} carga tus skills, plugins y servidores MCP en cada conversación, pero no informa de cuáles son.`}
        </p>
      ) : (
        <>
          <div className={styles.capsSummary}>
            {([
              [capabilities.plugins.length, 'plugins'],
              [capabilities.skills.length, 'skills'],
              [capabilities.mcpServers.length, 'servidores MCP'],
              [capabilities.agents.length, 'subagentes'],
            ] as const).map(([count, label]) => (
              <div key={label} className={styles.capsStat}>
                <strong>{count}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <input className="input" placeholder="Filtrar…" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filtrar capacidades" />
          <div className={styles.capsSection} style={{ marginTop: 'var(--space-4)' }}>
            <h3>Plugins</h3>
            <ChipList items={capabilities.plugins.filter((p) => match(p.name)).map((p) => ({ key: p.name, label: p.version ? `${p.name} · ${p.version}` : p.name }))} />
          </div>
          <div className={styles.capsSection}>
            <h3>Servidores MCP</h3>
            <ChipList
              items={capabilities.mcpServers.filter((s) => match(s.name)).map((s) => ({
                key: s.name,
                label: `${s.name} · ${s.status === 'connected' ? 'conectado' : s.status === 'failed' ? 'sin conexión' : s.status}`,
                failed: s.status === 'failed',
              }))}
            />
          </div>
          <div className={styles.capsSection}>
            <h3>Skills · escribe / en el mensaje para usarlas</h3>
            <ChipList items={capabilities.skills.filter(match).map((skill) => ({ key: skill, label: skill }))} />
          </div>
          <div className={styles.capsSection}>
            <h3>Subagentes</h3>
            <ChipList items={capabilities.agents.filter(match).map((agent) => ({ key: agent, label: agent }))} />
          </div>
          <p className={cs.composerHint} style={{ marginTop: 'var(--space-4)' }}>
            <span>
              {capabilities.toolsCount} herramientas · Claude Code {capabilities.version ?? ''} · leído{' '}
              {formatRelativeDay(capabilities.updatedAt).toLowerCase()}
            </span>
          </p>
        </>
      )}
    </Modal>
  );
}

const CHOOSE_FOLDER = '__elegir__';

interface AgentsProps {
  active: boolean;
  onNavigate: (page: AiPage) => void;
  /** Modo de trabajo activo: decide modelo, esfuerzo, permisos e instrucciones del agente. */
  preset: Preset;
}

export function Agents({ active, onNavigate, preset }: AgentsProps) {
  const { showToast } = useToast();
  const { conversations, send, stop, remove } = useAgentConversations();
  const [engines, setEngines] = useState<AgentEngineInfo[] | null>(null);
  const [workspace, setWorkspace] = useState<AgentWorkspace | null>(null);
  const [capabilities, setCapabilities] = useState<AgentCapabilities | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [engineChoice, setEngineChoice] = useState<AgentEngine>(preset.agent.engine);
  const [folderChoice, setFolderChoice] = useState('');
  const [draft, setDraft] = useState('');
  const [showCaps, setShowCaps] = useState(false);
  const [toDelete, setToDelete] = useState<AgentConversation | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  useEffect(() => {
    if (!active || engines) return;
    let cancelled = false;
    Promise.all([window.api.agents.engines(), window.api.agents.workspace()]).then(
      ([loadedEngines, loadedWorkspace]) => {
        if (cancelled) return;
        setEngines(loadedEngines);
        setWorkspace(loadedWorkspace);
      },
      () => !cancelled && setEngines([]),
    );
    return () => {
      cancelled = true;
    };
  }, [active, engines]);

  const current = conversations.find((conversation) => conversation.id === selectedId);
  const engine = current?.engine ?? engineChoice;
  const folder = current?.folder ?? (folderChoice || workspace?.defaultFolder || '');
  const generating = pendingAgentReply(current) !== undefined;
  const engineInfo = engines?.find((item) => item.id === engine);

  // Se vuelve a leer al terminar cada respuesta: es cuando el agente acaba de informar de lo que cargó.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    window.api.agents.capabilities(engine).then(
      (loaded) => !cancelled && setCapabilities(loaded),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [active, engine, generating]);

  useEffect(() => {
    const thread = threadRef.current;
    if (thread && stickToBottom.current) thread.scrollTop = thread.scrollHeight;
  }, [current?.messages, selectedId]);

  const slashMatches = useMemo(() => {
    const typed = /^\/(\S*)$/.exec(draft);
    if (!typed || !capabilities) return [];
    const query = (typed[1] ?? '').toLowerCase();
    const names = [...new Set([...capabilities.skills, ...capabilities.slashCommands])];
    return names.filter((name) => name.toLowerCase().startsWith(query)).slice(0, MAX_SLASH_SUGGESTIONS);
  }, [draft, capabilities]);

  const copy = useCallback(
    (text: string) => {
      navigator.clipboard.writeText(text).then(
        () => showToast('Copiado al portapapeles.', 'success'),
        () => showToast('No se ha podido copiar.', 'error'),
      );
    },
    [showToast],
  );

  const submit = () => {
    const text = draft.trim();
    if (!text || generating || !folder) return;
    const id = send(current?.id ?? null, {
      engine,
      folder,
      prompt: text,
      // Los alias del modo (sonnet, opus…) son de Claude; Codex usa el modelo de su configuración.
      model: engine === 'claude' ? preset.agent.model : '',
      effort: preset.agent.effort,
      permission: preset.agent.permission,
      systemPrompt: preset.instructions,
    });
    stickToBottom.current = true;
    setSelectedId(id);
    setDraft('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const chooseFolder = async (value: string) => {
    if (value !== CHOOSE_FOLDER) return setFolderChoice(value);
    const picked = await window.api.agents.chooseFolder().catch(() => null);
    if (!picked) return;
    setWorkspace((ws) => (ws ? { ...ws, folders: [picked, ...ws.folders.filter((item) => item !== picked)] } : ws));
    setFolderChoice(picked);
  };


  const startNew = () => {
    setSelectedId(null);
    setDraft('');
    inputRef.current?.focus();
  };

  if (!engines) {
    return (
      <div className={cs.center}>
        <Spinner />
      </div>
    );
  }

  const canChat = engineInfo?.canChat === true;

  return (
    <div className={cs.layout}>
      <aside className={cs.history} aria-label="Conversaciones con agentes">
        <Button variant="primary" icon={<Icon name="plus" size={15} />} onClick={startNew}>
          Nueva conversación
        </Button>
        <span className={cs.historyLabel}>Recientes</span>
        {conversations.length === 0 ? (
          <p className={cs.historyEmpty}>Tus conversaciones con Claude y Codex aparecerán aquí. Se guardan solo en este equipo.</p>
        ) : (
          <ul className={cs.convList}>
            {conversations.map((conversation) => (
              <li key={conversation.id} className={cs.convItem}>
                <button
                  className={cs.conv}
                  data-active={conversation.id === selectedId}
                  onClick={() => {
                    stickToBottom.current = true;
                    setSelectedId(conversation.id);
                  }}
                >
                  <span className={cs.convTitle}>{conversation.title}</span>
                  <span className={cs.convMeta}>
                    {pendingAgentReply(conversation) && <span className={cs.liveDot} aria-label="Respondiendo" />}
                    {ENGINE_NAMES[conversation.engine]} · {folderName(conversation.folder, workspace)} ·{' '}
                    {formatRelativeDay(conversation.updatedAt)}
                  </span>
                </button>
                <button className={cs.convDelete} onClick={() => setToDelete(conversation)} aria-label={`Borrar «${conversation.title}»`}>
                  <Icon name="trash" size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className={cs.main}>
        <header className={cs.header}>
          <div className={styles.segmented} role="group" aria-label="Agente">
            {engines.map((item) => (
              <button
                key={item.id}
                data-active={engine === item.id}
                disabled={!item.installed || current !== undefined}
                title={item.note ?? `${item.name} ${item.version ?? ''}`}
                onClick={() => setEngineChoice(item.id)}
              >
                {item.name}
              </button>
            ))}
          </div>
          <select
            className={`select ${styles.folderSelect}`}
            value={folder}
            disabled={current !== undefined}
            onChange={(event) => void chooseFolder(event.target.value)}
            aria-label="Carpeta de trabajo"
            title={folder}
          >
            {workspace && <option value={workspace.defaultFolder}>Carpeta de Nexus</option>}
            {workspace?.folders.map((item) => (
              <option key={item} value={item}>
                {folderName(item, workspace)}
              </option>
            ))}
            <option value={CHOOSE_FOLDER}>Elegir otra carpeta…</option>
          </select>
          <div className={cs.headerText}>
            <span
              className={styles.levelLine}
              title={`Modo ${preset.name} · esfuerzo ${labelOf(EFFORTS, preset.agent.effort).toLowerCase()} · ${labelOf(PERMISSIONS, preset.agent.permission)}`}
            >
              {/* El nombre del modo ya está en la barra lateral; aquí solo cabe el nivel. */}
              <Badge tone="accent">
                {engine === 'claude' ? `${labelOf(CLAUDE_MODELS, preset.agent.model).split(' · ')[0]} · ` : ''}
                {labelOf(EFFORTS, preset.agent.effort).toLowerCase()}
              </Badge>
              <Badge tone={preset.agent.permission === 'read' ? 'success' : 'warning'}>
                {labelOf(PERMISSIONS, preset.agent.permission)}
              </Badge>
            </span>
          </div>
          <Button variant="ghost" size="sm" icon={<Icon name="sliders" size={14} />} onClick={() => onNavigate('presets')}>
            Modo
          </Button>
          {canChat && (
            <Button variant="ghost" size="sm" icon={<Icon name="layers" size={14} />} onClick={() => setShowCaps(true)}>
              Capacidades
            </Button>
          )}
        </header>

        <div
          className={cs.thread}
          ref={threadRef}
          onScroll={() => {
            const thread = threadRef.current;
            if (thread) stickToBottom.current = thread.scrollHeight - thread.scrollTop - thread.clientHeight < STICK_THRESHOLD_PX;
          }}
        >
          <div className={cs.threadInner}>
            {!canChat ? (
              <p className={cs.historyEmpty}>{engineInfo?.note ?? 'Este agente no está disponible.'}</p>
            ) : !current || current.messages.length === 0 ? (
              <div className={cs.welcome}>
                <span className={cs.welcomeIcon}>
                  <Icon name="bot" size={22} />
                </span>
                <h2>Habla con {engineInfo?.name}</h2>
                <p>
                  Usa tu cuenta, tus plugins, skills y servidores MCP, igual que en su aplicación, y trabaja en la carpeta elegida. Cada
                  mensaje consume de tu plan de {engineInfo?.vendor}.
                </p>
              </div>
            ) : (
              current.messages.map((message) =>
                message.role === 'user' ? (
                  <div key={message.id} className={cs.user}>
                    {message.content}
                  </div>
                ) : (
                  <AgentReply key={message.id} message={message} onCopy={copy} />
                ),
              )
            )}
          </div>
        </div>

        <div className={cs.composerWrap}>
          {slashMatches.length > 0 && (
            <div className={styles.slash} aria-label="Skills y comandos">
              {slashMatches.map((name) => (
                <button
                  key={name}
                  onClick={() => {
                    setDraft(`/${name} `);
                    inputRef.current?.focus();
                  }}
                >
                  /{name}
                </button>
              ))}
            </div>
          )}
          <div className={cs.composer}>
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={`Escribe a ${engineInfo?.name ?? 'el agente'}… (/ para skills)`}
              rows={1}
              aria-label="Mensaje"
              disabled={!canChat}
            />
            {generating && current ? (
              <Button icon={<Icon name="square" size={13} />} onClick={() => stop(current.id)}>
                Detener
              </Button>
            ) : (
              <Button variant="primary" icon={<Icon name="send" size={14} />} onClick={submit} disabled={!draft.trim() || !canChat}>
                Enviar
              </Button>
            )}
          </div>
          <p className={cs.composerHint}>
            <span>Enter para enviar · Mayús + Enter para una línea nueva</span>
            <span>{folder ? folderName(folder, workspace) : ''}</span>
          </p>
        </div>
      </section>

      {showCaps && (
        <CapabilitiesModal engine={engine} capabilities={capabilities} onClose={() => setShowCaps(false)} />
      )}
      {toDelete && (
        <ConfirmDialog
          title="Borrar conversación"
          message={`Se borrará «${toDelete.title}» de Nexus. La sesión del agente sigue en su propio historial.`}
          confirmLabel="Borrar"
          danger
          onConfirm={() => {
            remove(toDelete.id);
            if (toDelete.id === selectedId) setSelectedId(null);
            setToDelete(null);
          }}
          onCancel={() => setToDelete(null)}
        />
      )}
    </div>
  );
}
