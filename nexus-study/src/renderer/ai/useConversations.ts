import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage, KeepAlive } from '@shared/types';
import {
  loadConversations,
  makeTitle,
  MAX_CONVERSATIONS,
  saveConversations,
  withoutRequest,
  type Conversation,
  type StoredMessage,
} from './conversations';
import { errorText } from './format';

/** Lo bastante corto para no perder nada al cerrar y lo bastante largo para no escribir en cada trozo. */
const SAVE_DELAY_MS = 800;

/** La respuesta en curso de una conversación, si la hay: es siempre la que lleva requestId. */
export function pendingReply(conversation: Conversation | undefined): StoredMessage | undefined {
  return conversation?.messages.find((message) => message.requestId !== undefined);
}

/**
 * Conversaciones del chat local y las respuestas en curso.
 *
 * Vive por encima de la pantalla visible a propósito: la suscripción a los eventos se hace una sola
 * vez y cada trozo se apunta a la conversación que lo pidió, aunque el usuario esté mirando otra o
 * haya salido del espacio. Al llegar un trozo solo se sustituye el objeto del mensaje que crece; el
 * resto conserva su identidad y React.memo evita repintarlos.
 */
export function useConversations() {
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  /** requestId → conversación que lo pidió. Se apunta antes de llamar a chat(), que es asíncrono. */
  const requests = useRef(new Map<string, string>());
  const latest = useRef(conversations);

  const patchReply = useCallback((requestId: string, patch: (message: StoredMessage) => StoredMessage) => {
    const conversationId = requests.current.get(requestId);
    if (!conversationId) return;
    setConversations((list) =>
      list.map((conversation) =>
        conversation.id !== conversationId
          ? conversation
          : {
              ...conversation,
              messages: conversation.messages.map((message) => (message.requestId === requestId ? patch(message) : message)),
            },
      ),
    );
  }, []);

  /** Cierra una respuesta una sola vez, venga el final por un evento, por un fallo o por Detener. */
  const finish = useCallback(
    (requestId: string, result: Partial<StoredMessage>) => {
      if (!requests.current.has(requestId)) return;
      patchReply(requestId, (message) => withoutRequest({ ...message, ...result }));
      requests.current.delete(requestId);
    },
    [patchReply],
  );

  useEffect(() => {
    const pending = requests.current;
    const unsubscribe = window.api.ai.onChatEvent((event) => {
      if (!pending.has(event.requestId)) return;
      switch (event.type) {
        case 'delta':
          patchReply(event.requestId, (message) => ({
            ...message,
            content: message.content + event.content,
            thinking: (message.thinking ?? '') + event.thinking,
          }));
          break;
        case 'done':
          finish(event.requestId, { stats: event.stats });
          break;
        case 'error':
          finish(event.requestId, { error: event.message });
          break;
        case 'aborted':
          finish(event.requestId, { stopped: true });
          break;
      }
    });
    return () => {
      unsubscribe();
      // Solo ocurre si el espacio se desmonta de verdad: nadie va a recoger ya esas respuestas.
      pending.forEach((_conversationId, requestId) => void window.api.ai.cancelChat(requestId).catch(() => undefined));
    };
  }, [patchReply, finish]);

  // Se guarda con un pequeño retardo: mientras llegan trozos el temporizador se reinicia, así que
  // en la práctica se escribe al terminar cada respuesta y no en cada token.
  useEffect(() => {
    latest.current = conversations;
    const id = setTimeout(() => saveConversations(conversations), SAVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [conversations]);

  // Al cerrar la ventana no hay retardo que valga: lo último que se hizo se escribe ya.
  useEffect(() => {
    const flush = () => saveConversations(latest.current);
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  /** Envía un mensaje y devuelve la conversación en la que ha quedado (nueva si no había ninguna). */
  const send = useCallback(
    (
      conversationId: string | null,
      model: string,
      text: string,
      think: boolean | undefined,
      options: { temperature?: number; keepAlive?: KeepAlive; system?: string } = {},
    ): string => {
      const now = new Date().toISOString();
      const requestId = crypto.randomUUID();
      const existing = conversations.find((conversation) => conversation.id === conversationId);
      const id = existing?.id ?? crypto.randomUUID();
      const question: StoredMessage = { id: crypto.randomUUID(), role: 'user', content: text };
      const reply: StoredMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        thinking: '',
        model,
        requestId,
        startedAt: Date.now(),
      };
      // Al modelo solo le llega lo que se dijo: ni el razonamiento, ni respuestas vacías o fallidas.
      const history: ChatMessage[] = [...(existing?.messages ?? []), question]
        .filter((message) => message.content.trim() !== '' && !message.error)
        .map((message): ChatMessage => ({ role: message.role, content: message.content }));
      // Las instrucciones del modo de trabajo van delante, como mensaje de sistema, y no se guardan en el hilo.
      if (options.system) history.unshift({ role: 'system', content: options.system });
      const conversation: Conversation = existing
        ? { ...existing, model, updatedAt: now, messages: [...existing.messages, question, reply] }
        : { id, title: makeTitle(text), model, createdAt: now, updatedAt: now, messages: [question, reply] };

      setConversations((list) => [conversation, ...list.filter((item) => item.id !== id)].slice(0, MAX_CONVERSATIONS));
      requests.current.set(requestId, id);
      window.api.ai.chat(requestId, { model, messages: history, think, temperature: options.temperature, keepAlive: options.keepAlive }).then(
        // Los eventos ya han cerrado la respuesta; esto solo cubre que alguno no llegara.
        () => finish(requestId, {}),
        (error: unknown) => finish(requestId, { error: errorText(error, 'No se ha podido contactar con Ollama.') }),
      );
      return id;
    },
    [conversations, finish],
  );

  const stop = useCallback(
    (conversationId: string) => {
      requests.current.forEach((owner, requestId) => {
        if (owner !== conversationId) return;
        window.api.ai
          .cancelChat(requestId)
          .catch(() => undefined)
          .finally(() => finish(requestId, { stopped: true }));
      });
    },
    [finish],
  );

  const remove = useCallback(
    (conversationId: string) => {
      stop(conversationId);
      setConversations((list) => list.filter((conversation) => conversation.id !== conversationId));
    },
    [stop],
  );

  return { conversations, send, stop, remove };
}
