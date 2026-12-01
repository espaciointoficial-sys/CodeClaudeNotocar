// Conversaciones del chat local y su copia en este equipo.
//
// Se guardan en localStorage y no en la base de datos porque son de este renderer y de nadie más:
// no se sincronizan, no se exportan y no las lee el proceso principal. Todo acceso va en try/catch,
// porque el almacenamiento puede estar lleno o desactivado y eso nunca debe romper el chat.
import type { ChatStats } from '@shared/types';

export interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Razonamiento que el modelo envía aparte. Solo en respuestas. */
  thinking?: string;
  /** Modelo que escribió la respuesta: una conversación puede cambiar de modelo a mitad. */
  model?: string;
  stats?: ChatStats;
  /** Texto del fallo si la respuesta no pudo completarse. */
  error?: string;
  /** La respuesta se cortó antes de terminar, a mano o al cerrar la aplicación. */
  stopped?: boolean;
  /** Solo mientras llega la respuesta: el identificador de la petición y cuándo se hizo. */
  requestId?: string;
  startedAt?: number;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  messages: StoredMessage[];
}

const STORAGE_KEY = 'nexus.ai.conversations';
export const MAX_CONVERSATIONS = 50;
const MAX_TITLE_LENGTH = 60;

export function makeTitle(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > MAX_TITLE_LENGTH ? `${line.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…` : line || 'Conversación';
}

function isMessage(value: unknown): value is StoredMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<StoredMessage>;
  return typeof message.id === 'string' && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string';
}

/**
 * Si la aplicación se cerró mientras llegaba una respuesta, el mensaje se guardó a medias con su
 * marca de «en curso». Al volver ya no hay nada que esperar: se marca como cortado para que no se
 * quede para siempre en «Cargando…».
 */
function settle(message: StoredMessage): StoredMessage {
  if (message.requestId === undefined && message.startedAt === undefined) return message;
  return withoutRequest({ ...message, stopped: true });
}

/** Quita las marcas de «respuesta en curso», que no tienen sentido fuera de esta sesión. */
export function withoutRequest(message: StoredMessage): StoredMessage {
  const settled = { ...message };
  delete settled.requestId;
  delete settled.startedAt;
  return settled;
}

export function loadConversations(): Conversation[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Conversation => {
        const conversation = item as Partial<Conversation> | null;
        return (
          !!conversation &&
          typeof conversation.id === 'string' &&
          typeof conversation.title === 'string' &&
          typeof conversation.updatedAt === 'string' &&
          Array.isArray(conversation.messages)
        );
      })
      .slice(0, MAX_CONVERSATIONS)
      .map((conversation) => ({
        ...conversation,
        model: typeof conversation.model === 'string' ? conversation.model : '',
        createdAt: typeof conversation.createdAt === 'string' ? conversation.createdAt : conversation.updatedAt,
        messages: conversation.messages.filter(isMessage).map(settle),
      }));
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)));
  } catch {
    /* almacenamiento lleno o no disponible: la conversación sigue en pantalla, solo no persiste */
  }
}
