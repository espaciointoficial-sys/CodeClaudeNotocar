import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AiPage } from '../AiWorkspace';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Icon, type IconName } from '../../components/ui/Icon';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../contexts/ToastContext';
import { formatRelativeDay } from '../../lib/format';
import type { Conversation, StoredMessage } from '../conversations';
import { canChat, capabilityLabel, errorText, formatStats, hasThinking } from '../format';
import { splitBlocks, splitInline } from '../messageText';
import { OllamaOffline } from '../OllamaOffline';
import { pendingReply, useConversations } from '../useConversations';
import { useOllamaStatus } from '../useOllamaStatus';
import { KEEP_ALIVES, labelOf, type Preset } from '../presets';
import styles from './Chat.module.css';

/** Mientras Ollama no responde se vuelve a mirar solo, para notar que ya se ha abierto. */
const RETRY_MS = 4000;
/** A partir de aquí la espera ya no es «pensar»: el modelo se está cargando en memoria. */
const LOADING_HINT_AFTER_S = 3;
/** Cerca del final del hilo se sigue la respuesta; si el usuario ha subido a leer, no se le mueve. */
const STICK_THRESHOLD_PX = 80;
const THINK_STORAGE_KEY = 'nexus.ai.think';

/** Puntos de partida pensados para estudiar; rellenan el cuadro, no envían nada solos. */
const SUGGESTIONS: { icon: IconName; title: string; hint: string; prompt: string }[] = [
  { icon: 'book', title: 'Explícame un concepto', hint: 'Con palabras sencillas y un ejemplo', prompt: 'Explícame de forma sencilla, con un ejemplo, qué es ' },
  { icon: 'file-text', title: 'Resume un texto', hint: 'En puntos clave', prompt: 'Resume en puntos clave el siguiente texto:\n\n' },
  { icon: 'check-circle', title: 'Ponme a prueba', hint: 'Preguntas tipo test', prompt: 'Hazme 5 preguntas tipo test, con sus respuestas al final, sobre ' },
  { icon: 'edit', title: 'Revisa mi código', hint: 'Qué mejorar y por qué', prompt: 'Revisa este código y explícame qué mejorarías y por qué:\n\n' },
];

function readThinkPreference(): boolean {
  try {
    return localStorage.getItem(THINK_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

// ---- Texto de los mensajes ----
// Todo se pinta como elementos de React, nunca como HTML: un modelo que devolviera marcado no
// debe poder inyectar nada en un renderer que puede pedir acciones al sistema.

function InlineText({ text }: { text: string }) {
  return (
    <>
      {splitInline(text).map((part, index) =>
        part.type === 'code' ? (
          <code key={index} className={styles.inlineCode}>
            {part.text}
          </code>
        ) : part.type === 'strong' ? (
          <strong key={index}>{part.text}</strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

export function MessageContent({ text, onCopy }: { text: string; onCopy: (text: string) => void }) {
  return (
    <>
      {splitBlocks(text).map((block, index) =>
        block.type === 'text' ? (
          <p key={index} className={styles.text}>
            <InlineText text={block.text} />
          </p>
        ) : (
          <div key={index} className={styles.code}>
            <div className={styles.codeHead}>
              <span>{block.lang || 'código'}</span>
              <button className={styles.iconButton} onClick={() => onCopy(block.code)} aria-label="Copiar el código">
                <Icon name="copy" size={12} />
                Copiar
              </button>
            </div>
            <pre>
              <code>{block.code}</code>
            </pre>
          </div>
        ),
      )}
    </>
  );
}

/** Contador mientras no llega nada: con modelos grandes la primera respuesta tarda en empezar. */
export function Waiting({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.round((now - startedAt) / 1000));
  return (
    <p className={styles.waiting} role="status">
      <span className={styles.spinner} aria-hidden="true" />
      {seconds < LOADING_HINT_AFTER_S ? 'Pensando…' : `Cargando el modelo en memoria… ${seconds} s`}
    </p>
  );
}

// memo: mientras llega una respuesta solo cambia el objeto del mensaje que crece; el resto del hilo
// conserva su identidad y no se vuelve a pintar con cada trozo.
const MessageView = memo(function MessageView({
  message,
  onCopy,
}: {
  message: StoredMessage;
  onCopy: (text: string) => void;
}) {
  if (message.role === 'user') return <div className={styles.user}>{message.content}</div>;

  const inProgress = message.requestId !== undefined;
  const waiting = inProgress && !message.content && !message.thinking;
  const stats = message.stats ? formatStats(message.stats) : [];

  return (
    <article className={styles.assistant}>
      <span className={styles.avatar} aria-hidden="true">
        <Icon name="sparkles" size={14} />
      </span>
      <div className={styles.body}>
        {message.model && <span className={styles.modelTag}>{message.model}</span>}
        {message.thinking ? (
          <details className={styles.thinking}>
            <summary>{inProgress && !message.content ? 'Razonando…' : 'Razonamiento'}</summary>
            <p>{message.thinking}</p>
          </details>
        ) : null}
        {waiting && message.startedAt !== undefined && <Waiting startedAt={message.startedAt} />}
        {message.content && <MessageContent text={message.content} onCopy={onCopy} />}
        {message.error && (
          <p className={styles.error} role="alert">
            <Icon name="alert-triangle" size={14} />
            {message.error}
          </p>
        )}
        {!inProgress && (message.content || message.stopped) && (
          <footer className={styles.meta}>
            {message.stopped && <span>Respuesta detenida</span>}
            {stats.map((part) => (
              <span key={part}>{part}</span>
            ))}
            {message.content && (
              <button className={styles.iconButton} onClick={() => onCopy(message.content)} aria-label="Copiar la respuesta">
                <Icon name="copy" size={12} />
                Copiar
              </button>
            )}
          </footer>
        )}
      </div>
    </article>
  );
});

interface ChatProps {
  active: boolean;
  onNavigate: (page: AiPage) => void;
  /** Modelo elegido, compartido con la pantalla Modelos. */
  model: string;
  onModelChange: (model: string) => void;
  /** Cambia cuando «Chatear» en Modelos pide empezar una conversación nueva. */
  newChatSignal: number;
  /** Modo de trabajo: temperatura, instrucciones y cuánto se queda el modelo en memoria. */
  preset: Preset;
}

export function Chat({ active, onNavigate, model, onModelChange, newChatSignal, preset }: ChatProps) {
  const { showToast } = useToast();
  // Una consulta al entrar y, si Ollama no responde, reintentos periódicos hasta que lo haga.
  const { status, checking, refresh } = useOllamaStatus(active, { retryMs: RETRY_MS });
  const { conversations, send, stop, remove } = useConversations();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [showThinking, setShowThinking] = useState(readThinkPreference);
  const [toDelete, setToDelete] = useState<Conversation | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  // «Chatear» desde Modelos abre una conversación nueva. Se ajusta durante el render, que es la
  // forma que recomienda React para derivar estado de una prop, en vez de con un efecto.
  const [seenSignal, setSeenSignal] = useState(newChatSignal);
  if (seenSignal !== newChatSignal) {
    setSeenSignal(newChatSignal);
    setSelectedId(null);
  }

  const chatModels = useMemo(() => (status?.models ?? []).filter(canChat), [status]);
  const currentModel = chatModels.find((item) => item.name === model) ?? chatModels[0];
  const current = conversations.find((conversation) => conversation.id === selectedId);
  const generating = pendingReply(current) !== undefined;
  const thinkingCapable = hasThinking(currentModel);

  // Seguir la respuesta mientras llega, salvo que el usuario haya subido a leer algo anterior.
  useEffect(() => {
    const thread = threadRef.current;
    if (thread && stickToBottom.current) thread.scrollTop = thread.scrollHeight;
  }, [current?.messages, selectedId]);

  const onThreadScroll = () => {
    const thread = threadRef.current;
    if (!thread) return;
    stickToBottom.current = thread.scrollHeight - thread.scrollTop - thread.clientHeight < STICK_THRESHOLD_PX;
  };

  const copy = useCallback(
    (text: string) => {
      navigator.clipboard.writeText(text).then(
        () => showToast('Copiado al portapapeles.', 'success'),
        () => showToast('No se ha podido copiar.', 'error'),
      );
    },
    [showToast],
  );

  // Saca de la memoria los modelos que Nexus cargó al conversar (no los que abrieran otras apps).
  const releaseMemory = () => {
    window.api.ai.unloadUsed().then(
      (names) =>
        showToast(
          names.length ? `Memoria liberada: ${names.join(', ')}.` : 'Ningún modelo cargado desde Nexus sigue en memoria.',
          names.length ? 'success' : 'info',
        ),
      (error: unknown) => showToast(errorText(error, 'No se ha podido liberar la memoria.'), 'error'),
    );
  };

  const submit = () => {
    const text = draft.trim();
    if (!text || !currentModel || generating) return;
    const id = send(current?.id ?? null, currentModel.name, text, thinkingCapable ? showThinking : undefined, {
      temperature: preset.local.temperature,
      keepAlive: preset.local.keepAlive,
      system: preset.instructions,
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

  const openConversation = (conversation: Conversation) => {
    stickToBottom.current = true;
    setSelectedId(conversation.id);
    // Seguir con el modelo con el que se habló, si sigue instalado.
    if (conversation.model && conversation.model !== model && chatModels.some((item) => item.name === conversation.model)) {
      onModelChange(conversation.model);
    }
  };

  const startNew = () => {
    setSelectedId(null);
    setDraft('');
    inputRef.current?.focus();
  };

  const toggleThinking = (value: boolean) => {
    setShowThinking(value);
    try {
      localStorage.setItem(THINK_STORAGE_KEY, value ? '1' : '0');
    } catch {
      /* almacenamiento no disponible: la preferencia simplemente no persiste */
    }
  };

  const applySuggestion = (prompt: string) => {
    setDraft(prompt);
    inputRef.current?.focus();
  };

  if (!status) {
    return (
      <div className={styles.center}>
        <Spinner />
      </div>
    );
  }

  if (!status.reachable) {
    return (
      <div className={styles.center}>
        <OllamaOffline onRetry={refresh} retrying={checking} />
      </div>
    );
  }

  if (!currentModel) {
    return (
      <div className={styles.center}>
        <EmptyState
          icon="layers"
          title="No hay modelos para conversar"
          description="Instala uno desde una terminal con «ollama pull nombre-del-modelo» (por ejemplo, ollama pull llama3.2) y vuelve a esta pantalla."
          action={
            <Button icon={<Icon name="refresh" size={15} />} loading={checking} onClick={refresh}>
              Volver a comprobar
            </Button>
          }
        />
      </div>
    );
  }

  const capabilities = currentModel.capabilities.filter((capability) => capability !== 'completion');

  return (
    <div className={styles.layout}>
      <aside className={styles.history} aria-label="Conversaciones">
        <Button variant="primary" icon={<Icon name="plus" size={15} />} onClick={startNew}>
          Nueva conversación
        </Button>
        <span className={styles.historyLabel}>Recientes</span>
        {conversations.length === 0 ? (
          <p className={styles.historyEmpty}>Tus conversaciones aparecerán aquí. Se guardan solo en este equipo.</p>
        ) : (
          <ul className={styles.convList}>
            {conversations.map((conversation) => (
              <li key={conversation.id} className={styles.convItem}>
                <button
                  className={styles.conv}
                  data-active={conversation.id === selectedId}
                  aria-current={conversation.id === selectedId ? 'true' : undefined}
                  onClick={() => openConversation(conversation)}
                >
                  <span className={styles.convTitle}>{conversation.title}</span>
                  <span className={styles.convMeta}>
                    {pendingReply(conversation) && <span className={styles.liveDot} aria-label="Respondiendo" />}
                    {conversation.model || 'Sin modelo'} · {formatRelativeDay(conversation.updatedAt)}
                  </span>
                </button>
                <button
                  className={styles.convDelete}
                  onClick={() => setToDelete(conversation)}
                  aria-label={`Borrar la conversación «${conversation.title}»`}
                  data-tooltip="Borrar"
                >
                  <Icon name="trash" size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className={styles.main}>
        <header className={styles.header}>
          <div className={styles.headerText}>
            <h1>{current?.title ?? 'Nueva conversación'}</h1>
            <span className={styles.headerSub}>
              <Icon name="shield" size={12} />
              Se procesa en este equipo con Ollama {status.version ? `v${status.version}` : ''}
              {capabilities.map((capability) => (
                <Badge key={capability} tone="accent">
                  {capabilityLabel(capability)}
                </Badge>
              ))}
            </span>
          </div>
          {thinkingCapable && (
            <label className={styles.switch}>
              <input type="checkbox" checked={showThinking} onChange={(event) => toggleThinking(event.target.checked)} />
              Razonamiento
            </label>
          )}
          <select
            className={`select ${styles.modelSelect}`}
            value={currentModel.name}
            onChange={(event) => onModelChange(event.target.value)}
            aria-label="Modelo"
          >
            {chatModels.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
                {item.parameterSize ? ` · ${item.parameterSize}` : ''}
              </option>
            ))}
          </select>
          <Button variant="ghost" size="sm" icon={<Icon name="cpu" size={14} />} onClick={releaseMemory}>
            Liberar memoria
          </Button>
          <Button variant="ghost" size="sm" icon={<Icon name="layers" size={14} />} onClick={() => onNavigate('models')}>
            Modelos
          </Button>
        </header>

        <div className={styles.thread} ref={threadRef} onScroll={onThreadScroll}>
          <div className={styles.threadInner}>
            {!current || current.messages.length === 0 ? (
              <div className={styles.welcome}>
                <span className={styles.welcomeIcon}>
                  <Icon name="sparkles" size={22} />
                </span>
                <h2>¿En qué te ayudo?</h2>
                <p>
                  Hablas con <strong>{currentModel.name}</strong>, que se ejecuta en tu ordenador. Lo que escribas aquí no
                  sale de él.
                </p>
                <div className={styles.suggestions}>
                  {SUGGESTIONS.map((suggestion) => (
                    <button key={suggestion.title} className={styles.suggestion} onClick={() => applySuggestion(suggestion.prompt)}>
                      <Icon name={suggestion.icon} size={16} />
                      <span className={styles.suggestionText}>
                        {suggestion.title}
                        <span>{suggestion.hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              current.messages.map((message) => <MessageView key={message.id} message={message} onCopy={copy} />)
            )}
          </div>
        </div>

        <div className={styles.composerWrap}>
          <div className={styles.composer}>
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={`Escribe a ${currentModel.name}…`}
              rows={1}
              aria-label="Mensaje"
            />
            {generating && current ? (
              <Button variant="secondary" icon={<Icon name="square" size={13} />} onClick={() => stop(current.id)}>
                Detener
              </Button>
            ) : (
              <Button variant="primary" icon={<Icon name="send" size={14} />} onClick={submit} disabled={!draft.trim()}>
                Enviar
              </Button>
            )}
          </div>
          <p className={styles.composerHint}>
            <span>Enter para enviar · Mayús + Enter para una línea nueva</span>
            <span>
              Modo {preset.name} · {labelOf(KEEP_ALIVES, preset.local.keepAlive)}
            </span>
          </p>
        </div>
      </section>

      {toDelete && (
        <ConfirmDialog
          title="Borrar conversación"
          message={`Se borrará «${toDelete.title}» de este equipo. No se puede deshacer.`}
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
