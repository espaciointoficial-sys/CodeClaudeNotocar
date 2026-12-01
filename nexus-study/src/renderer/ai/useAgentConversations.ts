import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentEffort, AgentEngine, AgentPermission } from '@shared/types';
import { errorText } from './format';
import { makeTitle } from './conversations';

// Conversaciones con los agentes (Claude, Codex). Se guardan en localStorage igual que las del chat
// local. Cada una queda atada a su agente y su carpeta: así puede continuarse la misma sesión del
// agente (--resume) y este recuerda lo hablado sin que Nexus tenga que reenviarle la historia.

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  tools?: { name: string; detail: string }[];
  notices?: string[];
  costUsd?: number | null;
  durationMs?: number | null;
  outputTokens?: number | null;
  error?: string;
  stopped?: boolean;
  requestId?: string;
  startedAt?: number;
}

export interface AgentConversation {
  id: string;
  title: string;
  engine: AgentEngine;
  folder: string;
  /** Sesión del agente que se continúa en cada mensaje; null hasta la primera respuesta. */
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
  messages: AgentMessage[];
}

export interface AgentSendOptions {
  engine: AgentEngine;
  folder: string;
  prompt: string;
  model: string;
  effort: AgentEffort;
  permission: AgentPermission;
  systemPrompt: string;
}

const STORAGE_KEY = 'nexus.ai.agentConversations';
const MAX_CONVERSATIONS = 50;
const MAX_TOOLS_PER_REPLY = 200;
const SAVE_DELAY_MS = 800;

function load(): AgentConversation[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return (parsed as AgentConversation[])
      .filter((item) => item && typeof item.id === 'string' && Array.isArray(item.messages))
      .slice(0, MAX_CONVERSATIONS)
      .map((conversation) => ({
        ...conversation,
        // Una respuesta que estaba llegando al cerrar ya no va a terminar: se marca como cortada.
        messages: conversation.messages.map((message) => {
          if (message.requestId === undefined) return message;
          const settled = { ...message, stopped: true };
          delete settled.requestId;
          delete settled.startedAt;
          return settled;
        }),
      }));
  } catch {
    return [];
  }
}

function save(conversations: AgentConversation[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)));
  } catch {
    /* almacenamiento lleno o no disponible: la conversación sigue en pantalla, solo no persiste */
  }
}

export function pendingAgentReply(conversation: AgentConversation | undefined): AgentMessage | undefined {
  return conversation?.messages.find((message) => message.requestId !== undefined);
}

export function useAgentConversations() {
  const [conversations, setConversations] = useState<AgentConversation[]>(load);
  /** requestId → conversación que lo pidió. */
  const requests = useRef(new Map<string, string>());
  const latest = useRef(conversations);

  const update = useCallback(
    (requestId: string, change: (conversation: AgentConversation, reply: AgentMessage) => Partial<AgentConversation> & { reply?: Partial<AgentMessage> }) => {
      const owner = requests.current.get(requestId);
      if (!owner) return;
      setConversations((list) =>
        list.map((conversation) => {
          if (conversation.id !== owner) return conversation;
          const reply = conversation.messages.find((message) => message.requestId === requestId);
          if (!reply) return conversation;
          const { reply: replyPatch, ...conversationPatch } = change(conversation, reply);
          return {
            ...conversation,
            ...conversationPatch,
            messages: replyPatch
              ? conversation.messages.map((message) => (message === reply ? { ...message, ...replyPatch } : message))
              : conversation.messages,
          };
        }),
      );
    },
    [],
  );

  const finish = useCallback(
    (requestId: string, patch: Partial<AgentMessage>) => {
      if (!requests.current.has(requestId)) return;
      update(requestId, () => ({ reply: { ...patch, requestId: undefined, startedAt: undefined } }));
      requests.current.delete(requestId);
    },
    [update],
  );

  useEffect(() => {
    const pending = requests.current;
    const unsubscribe = window.api.agents.onEvent((event) => {
      if (!pending.has(event.requestId)) return;
      switch (event.type) {
        case 'session':
          update(event.requestId, (_c, reply) => ({ sessionId: event.sessionId, reply: { model: event.model ?? reply.model } }));
          break;
        case 'delta':
          update(event.requestId, (_c, reply) => ({ reply: { content: reply.content + event.text } }));
          break;
        case 'tool':
          update(event.requestId, (_c, reply) => ({
            reply: { tools: [...(reply.tools ?? []), { name: event.name, detail: event.detail }].slice(-MAX_TOOLS_PER_REPLY) },
          }));
          break;
        case 'notice':
          update(event.requestId, (_c, reply) => ({ reply: { notices: [...(reply.notices ?? []), event.text] } }));
          break;
        case 'done':
          update(event.requestId, (_c, reply) => ({ reply: reply.content ? {} : { content: event.resultText ?? '' } }));
          finish(event.requestId, { costUsd: event.costUsd, durationMs: event.durationMs, outputTokens: event.outputTokens });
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
      pending.forEach((_owner, requestId) => void window.api.agents.cancel(requestId).catch(() => undefined));
    };
  }, [update, finish]);

  useEffect(() => {
    latest.current = conversations;
    const id = setTimeout(() => save(conversations), SAVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [conversations]);

  useEffect(() => {
    const flush = () => save(latest.current);
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  /** Envía un mensaje; continúa la sesión del agente si la conversación ya tenía una. */
  const send = useCallback(
    (conversationId: string | null, options: AgentSendOptions): string => {
      const now = new Date().toISOString();
      const requestId = crypto.randomUUID();
      const existing = conversations.find((conversation) => conversation.id === conversationId);
      const id = existing?.id ?? crypto.randomUUID();
      const question: AgentMessage = { id: crypto.randomUUID(), role: 'user', content: options.prompt };
      const reply: AgentMessage = { id: crypto.randomUUID(), role: 'assistant', content: '', requestId, startedAt: Date.now() };
      const conversation: AgentConversation = existing
        ? { ...existing, updatedAt: now, messages: [...existing.messages, question, reply] }
        : {
            id,
            title: makeTitle(options.prompt),
            engine: options.engine,
            folder: options.folder,
            sessionId: null,
            createdAt: now,
            updatedAt: now,
            messages: [question, reply],
          };
      setConversations((list) => [conversation, ...list.filter((item) => item.id !== id)].slice(0, MAX_CONVERSATIONS));
      requests.current.set(requestId, id);
      window.api.agents
        .send(requestId, {
          engine: conversation.engine,
          folder: conversation.folder,
          prompt: options.prompt,
          model: options.model,
          effort: options.effort,
          permission: options.permission,
          systemPrompt: options.systemPrompt,
          resumeId: conversation.sessionId ?? undefined,
        })
        .then(
          () => finish(requestId, {}),
          (error: unknown) => finish(requestId, { error: errorText(error, 'No se ha podido contactar con el agente.') }),
        );
      return id;
    },
    [conversations, finish],
  );

  const stop = useCallback((conversationId: string) => {
    requests.current.forEach((owner, requestId) => {
      if (owner === conversationId) void window.api.agents.cancel(requestId).catch(() => undefined);
    });
  }, []);

  const remove = useCallback(
    (conversationId: string) => {
      stop(conversationId);
      setConversations((list) => list.filter((conversation) => conversation.id !== conversationId));
    },
    [stop],
  );

  return { conversations, send, stop, remove };
}
