// Contrato de la API expuesta por el proceso principal al renderer a través del preload.
// Cada método corresponde a un canal IPC con el mismo nombre (ver IPC_CHANNELS).
import type {
  AcademicEvent,
  AgendaRange,
  AppSettings,
  AgentCapabilities,
  AgentEngine,
  AgentEngineInfo,
  AgentEvent,
  AgentRequest,
  AgentWorkspace,
  FocusBlockEvent,
  FocusBlockRequest,
  FocusBlockStatus,
  AppSettingsInput,
  AssistantInfo,
  Bookmark,
  BookmarkInput,
  ChatEvent,
  ChatRequest,
  DocumentFilters,
  DocumentInput,
  DocumentItem,
  DocumentUpdateInput,
  EventInput,
  Folder,
  FolderInput,
  HomeSummary,
  ImportResult,
  LibraryFilters,
  Note,
  NoteInput,
  OpenApp,
  OllamaStatus,
  StatsPeriod,
  StatsSummary,
  StudySession,
  StudySessionInput,
  StudyTask,
  Subject,
  SubjectInput,
  SubjectWithStats,
  SystemLatency,
  SystemQuickAction,
  SystemReport,
  SystemSample,
  SystemSnapshot,
  SystemStorageUsage,
  TaskFilters,
  TaskInput,
  UpdateStatus,
  WeatherResult,
} from './types';

export interface NexusApi {
  subjects: {
    list: (includeArchived?: boolean) => Promise<SubjectWithStats[]>;
    get: (id: string) => Promise<Subject | null>;
    create: (input: SubjectInput) => Promise<Subject>;
    update: (id: string, input: Partial<SubjectInput>) => Promise<Subject>;
    setArchived: (id: string, archived: boolean) => Promise<Subject>;
    reorder: (orderedIds: string[]) => Promise<void>;
    remove: (id: string) => Promise<void>;
    touchAccessed: (id: string) => Promise<void>;
  };
  folders: {
    listBySubject: (subjectId: string) => Promise<Folder[]>;
    create: (input: FolderInput) => Promise<Folder>;
    update: (id: string, input: Partial<FolderInput>) => Promise<Folder>;
    remove: (id: string) => Promise<void>;
  };
  documents: {
    listBySubject: (subjectId: string, filters?: DocumentFilters) => Promise<DocumentItem[]>;
    listLibrary: (filters?: LibraryFilters) => Promise<DocumentItem[]>;
    get: (id: string) => Promise<DocumentItem | null>;
    chooseFiles: () => Promise<string[]>;
    importFiles: (subjectId: string, filePaths: string[], input?: DocumentInput) => Promise<ImportResult[]>;
    update: (id: string, input: DocumentUpdateInput) => Promise<DocumentItem>;
    move: (id: string, folderId: string | null) => Promise<DocumentItem>;
    remove: (id: string) => Promise<void>;
    registerOpen: (id: string) => Promise<DocumentItem>;
    registerStudy: (id: string) => Promise<void>;
    setLastPage: (id: string, page: number) => Promise<void>;
  };
  notes: {
    listBySubject: (subjectId: string) => Promise<Note[]>;
    listByDocument: (documentId: string) => Promise<Note[]>;
    create: (input: NoteInput) => Promise<Note>;
    update: (id: string, input: Partial<NoteInput>) => Promise<Note>;
    remove: (id: string) => Promise<void>;
  };
  bookmarks: {
    listByDocument: (documentId: string) => Promise<Bookmark[]>;
    create: (input: BookmarkInput) => Promise<Bookmark>;
    update: (id: string, input: Partial<BookmarkInput>) => Promise<Bookmark>;
    remove: (id: string) => Promise<void>;
  };
  tasks: {
    listBySubject: (subjectId: string, filters?: TaskFilters) => Promise<StudyTask[]>;
    listAll: (filters?: TaskFilters) => Promise<StudyTask[]>;
    create: (input: TaskInput) => Promise<StudyTask>;
    update: (id: string, input: Partial<TaskInput>) => Promise<StudyTask>;
    setCompleted: (id: string, completed: boolean) => Promise<StudyTask>;
    remove: (id: string) => Promise<void>;
  };
  events: {
    list: (range?: AgendaRange) => Promise<AcademicEvent[]>;
    create: (input: EventInput) => Promise<AcademicEvent>;
    update: (id: string, input: Partial<EventInput>) => Promise<AcademicEvent>;
    remove: (id: string) => Promise<void>;
  };
  studySessions: {
    create: (input: StudySessionInput) => Promise<StudySession>;
    listBySubject: (subjectId: string) => Promise<StudySession[]>;
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (input: AppSettingsInput) => Promise<AppSettings>;
  };
  stats: {
    summary: (period: StatsPeriod) => Promise<StatsSummary>;
  };
  home: {
    summary: () => Promise<HomeSummary>;
  };
  system: {
    openExternal: (url: string) => Promise<void>;
    notify: (title: string, body: string) => Promise<void>;
  };
  weather: {
    current: (city: string) => Promise<WeatherResult>;
  };
  /**
   * Monitor local del equipo. Se consulta bajo demanda: no hay ningún sondeo en el proceso
   * principal, así que al salir del espacio Sistema el coste desaparece por sí solo.
   *
   * Ninguna de estas funciones acepta rutas, procesos ni comandos: la única que recibe algo es
   * runAction, y su argumento se valida contra una lista blanca fija en el proceso principal.
   */
  monitor: {
    /** Métricas baratas (Node y Electron). Apta para pedirse cada uno o dos segundos. */
    snapshot: () => Promise<SystemSnapshot>;
    /** Métricas caras (procesos, disco, GPU). Solo la piden las pantallas que las muestran. */
    sample: () => Promise<SystemSample>;
    /** Datos que no cambian durante la sesión. Se calcula una vez y se reutiliza. */
    report: () => Promise<SystemReport>;
    /** Espacio que ocupa Nexus Study. Recorre carpetas, así que solo se pide al abrir la pantalla. */
    storageUsage: () => Promise<SystemStorageUsage>;
    /** Acciones disponibles en este sistema operativo. */
    quickActions: () => Promise<SystemQuickAction[]>;
    /** Abre la herramienta nativa asociada a un identificador de la lista blanca. */
    runQuickAction: (id: string) => Promise<void>;
    /** Mide la latencia hasta la puerta de enlace local. No contacta con ningún servidor externo. */
    latency: () => Promise<SystemLatency>;
  };
  /**
   * Inteligencia artificial. Los asistentes solo se detectan y se abren; los modelos locales se
   * consultan a través de Ollama en 127.0.0.1. Ningún método acepta rutas ni comandos: los
   * identificadores se validan contra listas fijas y los modelos contra los que Ollama tiene.
   */
  ai: {
    /** Asistentes conocidos y si están instalados en este equipo. */
    assistants: () => Promise<AssistantInfo[]>;
    /** Abre un asistente. Devuelve false si el usuario cancela la elección de carpeta. */
    launchAssistant: (id: string) => Promise<boolean>;
    /** Estado de Ollama: si responde, su versión, los modelos instalados y los cargados. */
    ollamaStatus: () => Promise<OllamaStatus>;
    /**
     * Pide una respuesta a un modelo local. Las partes llegan por onChatEvent con el mismo
     * requestId; la promesa se resuelve cuando la respuesta termina, falla o se cancela.
     */
    chat: (requestId: string, request: ChatRequest) => Promise<void>;
    cancelChat: (requestId: string) => Promise<void>;
    /** Saca un modelo de la memoria sin esperar a que Ollama lo haga solo. */
    unloadModel: (model: string) => Promise<void>;
    /** Libera los modelos que Nexus ha cargado al conversar y siguen en memoria; devuelve cuáles. */
    unloadUsed: () => Promise<string[]>;
    /** Se invoca con cada evento de cualquier respuesta; devuelve una función para dejar de escuchar. */
    onChatEvent: (callback: (event: ChatEvent) => void) => () => void;
  };
  /**
   * Agentes (Claude, Codex) ejecutados desde Nexus con sus propios plugins y skills. Motor, modelo,
   * esfuerzo y permisos se validan contra listas fijas, la carpeta contra las elegidas con el
   * diálogo del sistema, y el mensaje viaja por la entrada estándar, nunca por la línea de órdenes.
   */
  agents: {
    engines: () => Promise<AgentEngineInfo[]>;
    workspace: () => Promise<AgentWorkspace>;
    /** Abre el diálogo de carpetas del sistema; devuelve la elegida o null si se cancela. */
    chooseFolder: () => Promise<string | null>;
    capabilities: (engine: AgentEngine) => Promise<AgentCapabilities | null>;
    /** Las partes llegan por onEvent; la promesa se resuelve cuando la respuesta termina. */
    send: (requestId: string, request: AgentRequest) => Promise<void>;
    cancel: (requestId: string) => Promise<void>;
    onEvent: (callback: (event: AgentEvent) => void) => () => void;
  };
  /**
   * Bloqueo de programas y sitios mientras se estudia. Las listas se validan en el proceso principal
   * (los procesos del sistema y el propio Nexus no se pueden bloquear) y nada necesita administrador.
   */
  focus: {
    status: () => Promise<FocusBlockStatus>;
    start: (request: FocusBlockRequest) => Promise<FocusBlockStatus>;
    stop: () => Promise<void>;
    openApps: () => Promise<OpenApp[]>;
    onEvent: (callback: (event: FocusBlockEvent) => void) => () => void;
  };
  updates: {
    getStatus: () => Promise<UpdateStatus>;
    check: () => Promise<UpdateStatus>;
    install: () => Promise<void>;
    /** Se invoca con cada cambio de estado; devuelve una función para dejar de escuchar. */
    onStatusChange: (callback: (status: UpdateStatus) => void) => () => void;
  };
}

/** Nombres de canal IPC, agrupados igual que la interfaz NexusApi (dominio:accion). */
export const IPC_CHANNELS = {
  subjects: {
    list: 'subjects:list',
    get: 'subjects:get',
    create: 'subjects:create',
    update: 'subjects:update',
    setArchived: 'subjects:setArchived',
    reorder: 'subjects:reorder',
    remove: 'subjects:remove',
    touchAccessed: 'subjects:touchAccessed',
  },
  folders: {
    listBySubject: 'folders:listBySubject',
    create: 'folders:create',
    update: 'folders:update',
    remove: 'folders:remove',
  },
  documents: {
    listBySubject: 'documents:listBySubject',
    listLibrary: 'documents:listLibrary',
    get: 'documents:get',
    chooseFiles: 'documents:chooseFiles',
    importFiles: 'documents:importFiles',
    update: 'documents:update',
    move: 'documents:move',
    remove: 'documents:remove',
    registerOpen: 'documents:registerOpen',
    registerStudy: 'documents:registerStudy',
    setLastPage: 'documents:setLastPage',
  },
  notes: {
    listBySubject: 'notes:listBySubject',
    listByDocument: 'notes:listByDocument',
    create: 'notes:create',
    update: 'notes:update',
    remove: 'notes:remove',
  },
  bookmarks: {
    listByDocument: 'bookmarks:listByDocument',
    create: 'bookmarks:create',
    update: 'bookmarks:update',
    remove: 'bookmarks:remove',
  },
  tasks: {
    listBySubject: 'tasks:listBySubject',
    listAll: 'tasks:listAll',
    create: 'tasks:create',
    update: 'tasks:update',
    setCompleted: 'tasks:setCompleted',
    remove: 'tasks:remove',
  },
  events: {
    list: 'events:list',
    create: 'events:create',
    update: 'events:update',
    remove: 'events:remove',
  },
  studySessions: {
    create: 'studySessions:create',
    listBySubject: 'studySessions:listBySubject',
  },
  settings: {
    get: 'settings:get',
    update: 'settings:update',
  },
  stats: {
    summary: 'stats:summary',
  },
  home: {
    summary: 'home:summary',
  },
  system: {
    openExternal: 'system:openExternal',
    notify: 'system:notify',
  },
  weather: {
    current: 'weather:current',
  },
  monitor: {
    snapshot: 'monitor:snapshot',
    sample: 'monitor:sample',
    report: 'monitor:report',
    storageUsage: 'monitor:storageUsage',
    quickActions: 'monitor:quickActions',
    runQuickAction: 'monitor:runQuickAction',
    latency: 'monitor:latency',
  },
  ai: {
    assistants: 'ai:assistants',
    launchAssistant: 'ai:launchAssistant',
    ollamaStatus: 'ai:ollamaStatus',
    chat: 'ai:chat',
    cancelChat: 'ai:cancelChat',
    unloadModel: 'ai:unloadModel',
    unloadUsed: 'ai:unloadUsed',
    chatEvent: 'ai:chatEvent',
  },
  focus: {
    status: 'focus:status',
    start: 'focus:start',
    stop: 'focus:stop',
    openApps: 'focus:openApps',
    event: 'focus:event',
  },
  agents: {
    engines: 'agents:engines',
    workspace: 'agents:workspace',
    chooseFolder: 'agents:chooseFolder',
    capabilities: 'agents:capabilities',
    send: 'agents:send',
    cancel: 'agents:cancel',
    event: 'agents:event',
  },
  updates: {
    getStatus: 'updates:getStatus',
    check: 'updates:check',
    install: 'updates:install',
    statusChanged: 'updates:statusChanged',
  },
} as const;
