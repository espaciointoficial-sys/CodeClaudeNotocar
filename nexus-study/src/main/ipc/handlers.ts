import { ipcMain, dialog, shell, Notification, BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { IPC_CHANNELS } from '../../shared/api.ts';
import type {
  FocusBlockEvent,
  AgendaRange,
  AppSettingsInput,
  BookmarkInput,
  ChatEvent,
  DocumentFilters,
  DocumentInput,
  DocumentUpdateInput,
  EventInput,
  FolderInput,
  HomeSummary,
  ImportResult,
  LibraryFilters,
  NoteInput,
  StatsPeriod,
  StudySessionInput,
  SubjectInput,
  TaskFilters,
  TaskInput,
} from '@shared/types';
import { SubjectsRepository } from '../repositories/subjects.repo.ts';
import { FoldersRepository } from '../repositories/folders.repo.ts';
import { DocumentsRepository } from '../repositories/documents.repo.ts';
import { NotesRepository } from '../repositories/notes.repo.ts';
import { BookmarksRepository } from '../repositories/bookmarks.repo.ts';
import { TasksRepository } from '../repositories/tasks.repo.ts';
import { EventsRepository } from '../repositories/events.repo.ts';
import { StudySessionsRepository } from '../repositories/studySessions.repo.ts';
import { SettingsRepository } from '../repositories/settings.repo.ts';
import { StatsRepository } from '../repositories/stats.repo.ts';
import { deleteDocumentFile, getDocumentsDir, importFileToStorage } from '../files/storage.ts';
import { extractPdfInfo } from '../files/pdf.ts';
import { fetchWeather } from '../services/weather.ts';
import { getFocusStatus, listOpenApps, startFocusBlock, stopFocusBlock, validateFocusRequest } from '../services/focusBlock.ts';
import { getSystemSample, getSystemSnapshot } from '../services/systemMonitor.ts';
import { getStorageUsage, getSystemReport } from '../services/systemReport.ts';
import { listQuickActions, measureLatency, runQuickAction } from '../services/systemActions.ts';
import { listAssistants, launchAssistant } from '../services/assistants.ts';
import { getOllamaStatus, streamChat, unloadModel, validateChatRequest } from '../services/ollama.ts';
import {
  findAgentExecutable,
  listAgentEngines,
  runAgent,
  validateAgentRequest,
} from '../services/agents.ts';
import type { AgentCapabilities, AgentEngine, AgentEvent, KeepAlive } from '../../shared/types.ts';
import { newId, ValidationError } from '../lib/util.ts';
import { assertString, assertStringArray } from './validate.ts';

export interface IpcContext {
  db: DatabaseSync;
  userDataDir: string;
  getMainWindow: () => BrowserWindow | null;
}

/** Envuelve un handler para traducir errores de dominio en mensajes claros y evitar que IPC se rompa silenciosamente. */
function handle<Args extends unknown[], Result>(
  channel: string,
  fn: (...args: Args) => Result | Promise<Result>,
): void {
  ipcMain.handle(channel, async (_event, ...args: Args) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      console.error(`[IPC:${channel}]`, error);
      throw error instanceof Error ? error : new Error('Error inesperado en el proceso principal.');
    }
  });
}

export function registerIpcHandlers(ctx: IpcContext): void {
  const subjects = new SubjectsRepository(ctx.db);
  const folders = new FoldersRepository(ctx.db);
  const documents = new DocumentsRepository(ctx.db);
  const notes = new NotesRepository(ctx.db);
  const bookmarks = new BookmarksRepository(ctx.db);
  const tasks = new TasksRepository(ctx.db);
  const events = new EventsRepository(ctx.db);
  const studySessions = new StudySessionsRepository(ctx.db);
  const settings = new SettingsRepository(ctx.db);
  const stats = new StatsRepository(ctx.db);
  const documentsDir = getDocumentsDir(ctx.userDataDir);

  // ---- Asignaturas ----
  handle(IPC_CHANNELS.subjects.list, (includeArchived?: boolean) => subjects.listWithStats(!!includeArchived));
  handle(IPC_CHANNELS.subjects.get, (id: string) => subjects.get(id));
  handle(IPC_CHANNELS.subjects.create, (input: SubjectInput) => subjects.create(input));
  handle(IPC_CHANNELS.subjects.update, (id: string, input: Partial<SubjectInput>) => subjects.update(id, input));
  handle(IPC_CHANNELS.subjects.setArchived, (id: string, archived: boolean) => subjects.setArchived(id, archived));
  handle(IPC_CHANNELS.subjects.reorder, (orderedIds: string[]) =>
    subjects.reorder(assertStringArray(orderedIds, 'orderedIds')),
  );
  handle(IPC_CHANNELS.subjects.remove, (id: string) => {
    for (const doc of documents.listBySubject(id)) {
      deleteDocumentFile(documentsDir, doc.internalPath);
    }
    subjects.remove(id);
  });
  handle(IPC_CHANNELS.subjects.touchAccessed, (id: string) => subjects.touchAccessed(id));

  // ---- Temas / carpetas ----
  handle(IPC_CHANNELS.folders.listBySubject, (subjectId: string) => folders.listBySubject(subjectId));
  handle(IPC_CHANNELS.folders.create, (input: FolderInput) => folders.create(input));
  handle(IPC_CHANNELS.folders.update, (id: string, input: Partial<FolderInput>) => folders.update(id, input));
  handle(IPC_CHANNELS.folders.remove, (id: string) => folders.remove(id));

  // ---- Documentos / apuntes ----
  handle(IPC_CHANNELS.documents.listBySubject, (subjectId: string, filters?: DocumentFilters) =>
    documents.listBySubject(subjectId, filters),
  );
  handle(IPC_CHANNELS.documents.listLibrary, (filters?: LibraryFilters) => documents.listLibrary(filters));
  handle(IPC_CHANNELS.documents.get, (id: string) => documents.get(id));
  handle(IPC_CHANNELS.documents.chooseFiles, async () => {
    const win = ctx.getMainWindow();
    if (!win) return [];
    const result = await dialog.showOpenDialog(win, {
      title: 'Importar apuntes',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documentos admitidos', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp'] }],
    });
    return result.canceled ? [] : result.filePaths;
  });
  handle(
    IPC_CHANNELS.documents.importFiles,
    async (subjectId: string, filePaths: string[], input?: DocumentInput): Promise<ImportResult[]> => {
      assertString(subjectId, 'subjectId');
      assertStringArray(filePaths, 'filePaths');
      const results: ImportResult[] = [];
      for (const filePath of filePaths) {
        const fileName = filePath.split(/[\\/]/).pop() ?? filePath;
        try {
          const tempId = newId();
          const copied = importFileToStorage(filePath, documentsDir, tempId);
          const { pageCount, contentText } =
            copied.fileType === 'pdf'
              ? await extractPdfInfo(join(documentsDir, copied.internalPath))
              : { pageCount: null, contentText: null };
          const title = input?.title?.trim() || copied.originalName.replace(/\.[^.]+$/, '');
          const created = documents.create({
            subjectId,
            folderId: input?.folderId ?? null,
            title,
            originalName: copied.originalName,
            internalPath: copied.internalPath,
            fileType: copied.fileType,
            sizeBytes: copied.sizeBytes,
            pageCount,
            tags: input?.tags,
            description: input?.description,
            contentText,
          });
          results.push({ success: true, fileName, document: created });
        } catch (error) {
          results.push({
            success: false,
            fileName,
            error: error instanceof Error ? error.message : 'No se pudo importar el archivo.',
          });
        }
      }
      return results;
    },
  );
  handle(IPC_CHANNELS.documents.update, (id: string, input: DocumentUpdateInput) => documents.update(id, input));
  handle(IPC_CHANNELS.documents.move, (id: string, folderId: string | null) => documents.move(id, folderId));
  handle(IPC_CHANNELS.documents.remove, (id: string) => {
    const removed = documents.remove(id);
    deleteDocumentFile(documentsDir, removed.internalPath);
  });
  handle(IPC_CHANNELS.documents.registerOpen, (id: string) => documents.registerOpen(id));
  handle(IPC_CHANNELS.documents.registerStudy, (id: string) => documents.registerStudy(id));
  handle(IPC_CHANNELS.documents.setLastPage, (id: string, page: number) => documents.setLastPage(id, page));

  // ---- Notas ----
  handle(IPC_CHANNELS.notes.listBySubject, (subjectId: string) => notes.listBySubject(subjectId));
  handle(IPC_CHANNELS.notes.listByDocument, (documentId: string) => notes.listByDocument(documentId));
  handle(IPC_CHANNELS.notes.create, (input: NoteInput) => notes.create(input));
  handle(IPC_CHANNELS.notes.update, (id: string, input: Partial<NoteInput>) => notes.update(id, input));
  handle(IPC_CHANNELS.notes.remove, (id: string) => notes.remove(id));

  // ---- Marcadores ----
  handle(IPC_CHANNELS.bookmarks.listByDocument, (documentId: string) => bookmarks.listByDocument(documentId));
  handle(IPC_CHANNELS.bookmarks.create, (input: BookmarkInput) => bookmarks.create(input));
  handle(IPC_CHANNELS.bookmarks.update, (id: string, input: Partial<BookmarkInput>) => bookmarks.update(id, input));
  handle(IPC_CHANNELS.bookmarks.remove, (id: string) => bookmarks.remove(id));

  // ---- Tareas ----
  handle(IPC_CHANNELS.tasks.listBySubject, (subjectId: string, filters?: TaskFilters) =>
    tasks.listBySubject(subjectId, filters),
  );
  handle(IPC_CHANNELS.tasks.listAll, (filters?: TaskFilters) => tasks.listAll(filters));
  handle(IPC_CHANNELS.tasks.create, (input: TaskInput) => tasks.create(input));
  handle(IPC_CHANNELS.tasks.update, (id: string, input: Partial<TaskInput>) => tasks.update(id, input));
  handle(IPC_CHANNELS.tasks.setCompleted, (id: string, completed: boolean) => tasks.setCompleted(id, completed));
  handle(IPC_CHANNELS.tasks.remove, (id: string) => tasks.remove(id));

  // ---- Eventos académicos ----
  handle(IPC_CHANNELS.events.list, (range?: AgendaRange) => events.list(range));
  handle(IPC_CHANNELS.events.create, (input: EventInput) => events.create(input));
  handle(IPC_CHANNELS.events.update, (id: string, input: Partial<EventInput>) => events.update(id, input));
  handle(IPC_CHANNELS.events.remove, (id: string) => events.remove(id));

  // ---- Sesiones de estudio ----
  handle(IPC_CHANNELS.studySessions.create, (input: StudySessionInput) => studySessions.create(input));
  handle(IPC_CHANNELS.studySessions.listBySubject, (subjectId: string) => studySessions.listBySubject(subjectId));

  // ---- Ajustes ----
  handle(IPC_CHANNELS.settings.get, () => settings.get());
  handle(IPC_CHANNELS.settings.update, (input: AppSettingsInput) => settings.update(input));

  // ---- Estadísticas ----
  handle(IPC_CHANNELS.stats.summary, (period: StatsPeriod) => stats.summary(period));

  // ---- Inicio ----
  handle(IPC_CHANNELS.home.summary, (): HomeSummary => {
    const pendingTasks = tasks.listAll({ status: 'pending' }).slice(0, 6);
    const now = new Date().toISOString();
    const upcomingEvents = events.list({ from: now }).slice(0, 6);
    const recentSubjects = subjects
      .listWithStats(false)
      .filter((s) => s.lastAccessedAt)
      .sort((a, b) => (b.lastAccessedAt ?? '').localeCompare(a.lastAccessedAt ?? ''))
      .slice(0, 4);
    const recentDocuments = documents
      .listLibrary({ sortBy: 'lastOpenedAt' })
      .filter((d) => d.lastOpenedAt)
      .slice(0, 5);
    const weekSummary = stats.summary('week');
    return {
      pendingTasks,
      upcomingEvents,
      recentSubjects,
      recentDocuments,
      weeklyStudySeconds: weekSummary.totalStudySeconds,
      weeklyGoalSeconds: 10 * 3600,
    };
  });

  // ---- Sistema ----
  handle(IPC_CHANNELS.system.openExternal, (url: string) => shell.openExternal(url));
  handle(IPC_CHANNELS.system.notify, (title: string, body: string) => {
    if (Notification.isSupported()) new Notification({ title, body }).show();
  });

  // ---- Tiempo ----
  handle(IPC_CHANNELS.weather.current, (city: string) => fetchWeather(typeof city === 'string' ? city : ''));

  // ---- Monitor del equipo ----
  // Salvo runQuickAction, ninguno acepta parámetros: el renderer solo puede pedir la foto completa,
  // nunca consultar rutas ni procesos concretos del equipo. runQuickAction recibe un identificador
  // que se valida contra una lista blanca fija; no hay forma de enviar un comando desde la interfaz.
  handle(IPC_CHANNELS.monitor.snapshot, () => getSystemSnapshot());
  handle(IPC_CHANNELS.monitor.sample, () => getSystemSample());
  handle(IPC_CHANNELS.monitor.report, () => getSystemReport());
  handle(IPC_CHANNELS.monitor.storageUsage, () => getStorageUsage(ctx.userDataDir));
  handle(IPC_CHANNELS.monitor.quickActions, () => listQuickActions());
  handle(IPC_CHANNELS.monitor.runQuickAction, (id: string) => runQuickAction(id, ctx.userDataDir));
  handle(IPC_CHANNELS.monitor.latency, () => measureLatency());

  registerAiHandlers(ctx);
  registerAgentHandlers(ctx);
  registerFocusHandlers(settings);
}

/** El aviso de Windows que corresponde a cada evento del bloqueo, o null si no merece ninguno. */
function focusNotice(event: FocusBlockEvent): { title: string; body: string } | null {
  if (event.type === 'blocked') {
    return event.kind === 'app'
      ? { title: `${event.name} está bloqueado`, body: 'Se está cerrando. Ya lo abrirás al terminar de estudiar.' }
      : { title: `${event.name} está bloqueado`, body: 'Al volver al navegador tienes unos segundos para cambiar de pestaña.' };
  }
  if (event.type === 'denied') {
    return { title: `No se puede cerrar ${event.name}`, body: 'Se ejecuta como administrador; ciérralo tú.' };
  }
  if (event.type === 'ended' && event.interrupted) {
    return { title: 'El bloqueo se ha interrumpido', body: 'Vuelve a activarlo desde Nexus Study.' };
  }
  // El final de una concentración ya lo avisa el propio Pomodoro.
  if (event.type === 'ended' && event.source === 'manual') {
    const plural = event.attempts === 1 ? 'distracción evitada' : 'distracciones evitadas';
    return { title: 'Bloqueo terminado', body: event.attempts > 0 ? `Buen trabajo: ${event.attempts} ${plural}.` : 'Buen trabajo, ni una distracción.' };
  }
  return null;
}

/** Bloqueo de distracciones. Los eventos van a todas las ventanas; los avisos, como mucho uno por minuto y motivo. */
function registerFocusHandlers(settings: SettingsRepository): void {
  const lastNotice = new Map<string, number>();
  const broadcast = (event: FocusBlockEvent) => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(IPC_CHANNELS.focus.event, event);
    const notice = focusNotice(event);
    if (!notice || !Notification.isSupported() || !settings.get().notificationsEnabled) return;
    if (Date.now() - (lastNotice.get(notice.title) ?? 0) < 60_000) return;
    lastNotice.set(notice.title, Date.now());
    new Notification(notice).show();
  };
  handle(IPC_CHANNELS.focus.status, () => getFocusStatus());
  handle(IPC_CHANNELS.focus.start, (request: unknown) => startFocusBlock(validateFocusRequest(request), broadcast));
  handle(IPC_CHANNELS.focus.stop, () => stopFocusBlock());
  handle(IPC_CHANNELS.focus.openApps, () => listOpenApps());
}

/** Respuestas de modelos locales en curso, para poder cancelarlas. */
const activeChats = new Map<string, AbortController>();
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// ---- Inteligencia artificial ----
// Asistentes: solo identificadores de una lista blanca; la ruta del ejecutable nunca viene del
// renderer. Modelos locales: la dirección de Ollama es fija (127.0.0.1) y cada petición se valida
// contra los modelos que Ollama tiene de verdad en ese momento.
function registerAiHandlers(ctx: IpcContext): void {
  handle(IPC_CHANNELS.ai.assistants, () => listAssistants());
  handle(IPC_CHANNELS.ai.launchAssistant, (id: string) =>
    launchAssistant(id, {
      openPath: (path) => shell.openPath(path),
      chooseFolder: async () => {
        const win = ctx.getMainWindow();
        if (!win) return null;
        const result = await dialog.showOpenDialog(win, {
          title: 'Elige la carpeta del proyecto',
          properties: ['openDirectory'],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
    }),
  );
  handle(IPC_CHANNELS.ai.ollamaStatus, () => getOllamaStatus());
  handle(IPC_CHANNELS.ai.unloadModel, (model: string) => unloadModel(model));
  handle(IPC_CHANNELS.ai.unloadUsed, () => unloadUsedModels());
  handle(IPC_CHANNELS.ai.cancelChat, (requestId: string) => {
    if (typeof requestId === 'string') activeChats.get(requestId)?.abort();
  });

  // chat necesita event.sender para enviar las partes, así que no pasa por handle(). Solo rechaza
  // un requestId inválido; cualquier otro fallo llega como evento 'error' y la promesa se resuelve,
  // tal y como promete la API.
  ipcMain.handle(IPC_CHANNELS.ai.chat, async (event, requestId: unknown, raw: unknown) => {
    if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId)) {
      throw new ValidationError('El identificador de la respuesta no es válido.');
    }
    if (activeChats.has(requestId)) throw new ValidationError('Ya hay una respuesta en curso con ese identificador.');

    const { sender } = event;
    const controller = new AbortController();
    // Si se cierra o recarga la ventana, nadie va a leer la respuesta: se corta para liberar Ollama.
    const abort = (): void => controller.abort();
    activeChats.set(requestId, controller);
    sender.once('destroyed', abort);

    const emit = (chatEvent: ChatEvent): void => {
      if (!sender.isDestroyed()) sender.send(IPC_CHANNELS.ai.chatEvent, chatEvent);
    };

    try {
      const status = await getOllamaStatus();
      if (!status.reachable) throw new ValidationError('Ollama no responde. Comprueba que está instalado y en marcha.');
      const request = validateChatRequest(raw, status.models);
      usedModels.set(request.model, request.keepAlive ?? '5m');
      const stats = await streamChat(request, {
        signal: controller.signal,
        onDelta: (content, thinking) => emit({ requestId, type: 'delta', content, thinking }),
      });
      emit({ requestId, type: 'done', stats });
    } catch (error) {
      if (controller.signal.aborted) {
        emit({ requestId, type: 'aborted' });
      } else if (error instanceof ValidationError) {
        emit({ requestId, type: 'error', message: error.message });
      } else {
        console.error(`[IPC:${IPC_CHANNELS.ai.chat}]`, error);
        emit({ requestId, type: 'error', message: 'Se ha perdido la conexión con Ollama a mitad de la respuesta.' });
      }
    } finally {
      activeChats.delete(requestId);
      if (!sender.isDestroyed()) sender.removeListener('destroyed', abort);
    }
  });
}

// ---- Modelos locales cargados por Nexus ----

/** Modelos que Nexus ha cargado al conversar, con el tiempo en memoria que se pidió la última vez. */
const usedModels = new Map<string, KeepAlive>();

/**
 * Libera los modelos que Nexus cargó y siguen en memoria. Con keepForever se respetan los que el
 * usuario pidió mantener siempre: es lo que se usa al cerrar la aplicación.
 */
export async function unloadUsedModels(options: { keepForever?: boolean } = {}): Promise<string[]> {
  if (usedModels.size === 0) return [];
  const status = await getOllamaStatus();
  const running = new Set(status.running.map((model) => model.name));
  const targets = [...usedModels]
    .filter(([name, keepAlive]) => running.has(name) && !(options.keepForever && keepAlive === 'forever'))
    .map(([name]) => name);
  await Promise.all(targets.map((name) => unloadModel(name).catch(() => undefined)));
  return targets;
}

// ---- Agentes (Claude, Codex) ----
// La carpeta es lo único sensible que llega del renderer: solo se acepta la carpeta propia de
// Nexus o una que el usuario haya elegido con el diálogo del sistema, que se recuerdan aquí.

const activeAgents = new Map<string, AbortController>();
const capabilitiesCache = new Map<AgentEngine, AgentCapabilities>();
const MAX_REMEMBERED_FOLDERS = 20;

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function registerAgentHandlers(ctx: IpcContext): void {
  const foldersFile = join(ctx.userDataDir, 'agent-folders.json');
  const capabilitiesFile = join(ctx.userDataDir, 'agent-capabilities.json');

  const defaultFolder = async (): Promise<string> => {
    const dir = join(ctx.userDataDir, 'agent-workspace');
    await fs.mkdir(dir, { recursive: true });
    return dir;
  };
  const rememberedFolders = async (): Promise<string[]> => {
    const list = await readJson<unknown>(foldersFile, []);
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
  };
  const assertAllowedFolder = async (folder: unknown): Promise<string> => {
    const allowed = [await defaultFolder(), ...(await rememberedFolders())];
    if (typeof folder !== 'string' || !allowed.includes(folder)) {
      throw new ValidationError('Esa carpeta no se ha elegido desde Nexus. Vuelve a elegirla.');
    }
    const info = await fs.stat(folder).catch(() => null);
    if (!info?.isDirectory()) throw new ValidationError('La carpeta de trabajo ya no existe.');
    return folder;
  };

  handle(IPC_CHANNELS.agents.engines, () => listAgentEngines());
  handle(IPC_CHANNELS.agents.workspace, async () => ({
    defaultFolder: await defaultFolder(),
    folders: await rememberedFolders(),
  }));
  handle(IPC_CHANNELS.agents.chooseFolder, async () => {
    const win = ctx.getMainWindow();
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, { title: 'Carpeta de trabajo del agente', properties: ['openDirectory'] });
    const folder = result.canceled ? null : (result.filePaths[0] ?? null);
    if (folder) {
      const next = [folder, ...(await rememberedFolders()).filter((item) => item !== folder)].slice(0, MAX_REMEMBERED_FOLDERS);
      await fs.writeFile(foldersFile, JSON.stringify(next), 'utf8');
    }
    return folder;
  });
  handle(IPC_CHANNELS.agents.capabilities, async (engine: unknown) => {
    if (engine !== 'claude' && engine !== 'codex' && engine !== 'antigravity') {
      throw new ValidationError('Ese agente no está disponible.');
    }
    if (!capabilitiesCache.has(engine)) {
      const stored = await readJson<Partial<Record<AgentEngine, AgentCapabilities>>>(capabilitiesFile, {});
      if (stored[engine]) capabilitiesCache.set(engine, stored[engine]);
    }
    return capabilitiesCache.get(engine) ?? null;
  });
  handle(IPC_CHANNELS.agents.cancel, (requestId: unknown) => {
    if (typeof requestId === 'string') activeAgents.get(requestId)?.abort();
  });

  // Igual que el chat local: necesita event.sender para enviar las partes de la respuesta.
  ipcMain.handle(IPC_CHANNELS.agents.send, async (event, requestId: unknown, raw: unknown) => {
    if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId)) {
      throw new ValidationError('El identificador de la respuesta no es válido.');
    }
    if (activeAgents.has(requestId)) throw new ValidationError('Ya hay una respuesta en curso con ese identificador.');
    const { sender } = event;
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    activeAgents.set(requestId, controller);
    sender.once('destroyed', abort);
    const emit = (agentEvent: AgentEvent): void => {
      if (!sender.isDestroyed()) sender.send(IPC_CHANNELS.agents.event, agentEvent);
    };

    try {
      const request = validateAgentRequest(raw);
      request.folder = await assertAllowedFolder(request.folder);
      const executable = await findAgentExecutable(request.engine);
      if (!executable) throw new ValidationError('Ese agente no está instalado en este equipo.');
      await runAgent(executable, request, {
        signal: controller.signal,
        onEvent: (agentEvent) => emit({ ...agentEvent, requestId } as AgentEvent),
        onCapabilities: (capabilities) => {
          capabilitiesCache.set(capabilities.engine, capabilities);
          void readJson<Record<string, unknown>>(capabilitiesFile, {}).then((stored) =>
            fs.writeFile(capabilitiesFile, JSON.stringify({ ...stored, [capabilities.engine]: capabilities }), 'utf8'),
          );
        },
      });
    } catch (error) {
      if (controller.signal.aborted) emit({ requestId, type: 'aborted' });
      else if (error instanceof ValidationError) emit({ requestId, type: 'error', message: error.message });
      else {
        console.error(`[IPC:${IPC_CHANNELS.agents.send}]`, error);
        emit({ requestId, type: 'error', message: 'El agente se ha detenido de forma inesperada.' });
      }
    } finally {
      activeAgents.delete(requestId);
      if (!sender.isDestroyed()) sender.removeListener('destroyed', abort);
    }
  });
}
