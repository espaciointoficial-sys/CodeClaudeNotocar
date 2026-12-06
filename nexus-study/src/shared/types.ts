// Tipos compartidos entre proceso principal, preload y renderer.
// Todas las fechas se representan como cadenas ISO 8601 (UTC).

export type SubjectStatus = 'active' | 'archived';

export interface Subject {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  professor: string | null;
  term: string | null;
  description: string | null;
  status: SubjectStatus;
  position: number;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string | null;
}

export interface SubjectInput {
  name: string;
  color: string;
  icon?: string | null;
  professor?: string | null;
  term?: string | null;
  description?: string | null;
}

export interface SubjectWithStats extends Subject {
  documentCount: number;
  pendingTaskCount: number;
  nextEventAt: string | null;
  nextEventTitle: string | null;
}

export interface Folder {
  id: string;
  subjectId: string;
  name: string;
  description: string | null;
  position: number;
  createdAt: string;
}

export interface FolderInput {
  subjectId: string;
  name: string;
  description?: string | null;
}

export const ALLOWED_DOCUMENT_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp'] as const;
export type DocumentFileType = (typeof ALLOWED_DOCUMENT_EXTENSIONS)[number];

export interface DocumentItem {
  id: string;
  subjectId: string;
  folderId: string | null;
  title: string;
  originalName: string;
  internalPath: string;
  fileType: DocumentFileType;
  sizeBytes: number;
  pageCount: number | null;
  tags: string[];
  description: string | null;
  isFavorite: boolean;
  importedAt: string;
  lastOpenedAt: string | null;
  lastStudiedAt: string | null;
  openCount: number;
  lastPage: number;
}

export interface DocumentInput {
  subjectId: string;
  folderId?: string | null;
  title?: string;
  description?: string | null;
  tags?: string[];
}

export interface DocumentUpdateInput {
  title?: string;
  folderId?: string | null;
  description?: string | null;
  tags?: string[];
  isFavorite?: boolean;
}

export interface ImportResult {
  success: boolean;
  fileName: string;
  document?: DocumentItem;
  error?: string;
}

export interface Note {
  id: string;
  subjectId: string;
  documentId: string | null;
  title: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoteInput {
  subjectId: string;
  documentId?: string | null;
  title?: string | null;
  content: string;
}

export interface Bookmark {
  id: string;
  documentId: string;
  page: number;
  label: string | null;
  note: string | null;
  createdAt: string;
}

export interface BookmarkInput {
  documentId: string;
  page: number;
  label?: string | null;
  note?: string | null;
}

export type TaskStatus = 'pending' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface StudyTask {
  id: string;
  subjectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface TaskInput {
  subjectId: string;
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  dueDate?: string | null;
}

export type AcademicEventType = 'exam' | 'assignment' | 'class' | 'study_session' | 'other';

export interface AcademicEvent {
  id: string;
  subjectId: string | null;
  title: string;
  type: AcademicEventType;
  startAt: string;
  endAt: string | null;
  description: string | null;
}

export interface EventInput {
  subjectId?: string | null;
  title: string;
  type: AcademicEventType;
  startAt: string;
  endAt?: string | null;
  description?: string | null;
}

export type StudySessionType = 'pomodoro' | 'free_reading' | 'review' | 'other';

export interface StudySession {
  id: string;
  subjectId: string | null;
  documentId: string | null;
  durationSeconds: number;
  startedAt: string;
  endedAt: string;
  type: StudySessionType;
}

export interface StudySessionInput {
  subjectId?: string | null;
  documentId?: string | null;
  durationSeconds: number;
  startedAt: string;
  endedAt: string;
  type: StudySessionType;
}

export type ThemePreference = 'light' | 'dark' | 'system';

export interface WidgetPreferences {
  summary: boolean;
  gmail: boolean;
  discord: boolean;
  pinterest: boolean;
}

export interface AppSettings {
  theme: ThemePreference;
  pomodoroFocusMinutes: number;
  pomodoroShortBreakMinutes: number;
  pomodoroLongBreakMinutes: number;
  pomodoroCycles: number;
  notificationsEnabled: boolean;
  widgets: WidgetPreferences;
  /** Ciudad usada para el widget de tiempo (Open-Meteo). Null = widget sin configurar. */
  weatherCity: string | null;
}

export type AppSettingsInput = Partial<AppSettings>;

export interface WeatherResult {
  ok: boolean;
  cityLabel?: string;
  temperature?: number;
  weatherCode?: number;
  error?: string;
}

// ---- Filtros de consulta ----

export interface DocumentFilters {
  subjectId?: string;
  folderId?: string | null;
  fileType?: DocumentFileType;
  favoritesOnly?: boolean;
  search?: string;
  sortBy?: 'name' | 'importedAt' | 'lastOpenedAt' | 'favorite';
}

export interface LibraryFilters extends Omit<DocumentFilters, 'sortBy'> {
  sortBy?: 'relevance' | 'lastOpenedAt' | 'importedAt' | 'name';
}

export interface TaskFilters {
  subjectId?: string;
  status?: TaskStatus | 'overdue' | 'upcoming' | 'all';
}

export interface AgendaRange {
  from?: string;
  to?: string;
  subjectId?: string;
  type?: AcademicEventType;
}

export type StatsPeriod = 'week' | 'month' | 'all';

export interface StudyTimeByDay {
  date: string;
  seconds: number;
}

export interface StudyTimeBySubject {
  subjectId: string;
  subjectName: string;
  subjectColor: string;
  seconds: number;
}

export interface MostOpenedDocument {
  documentId: string;
  title: string;
  subjectName: string;
  openCount: number;
}

export interface StatsSummary {
  totalStudySeconds: number;
  studyTimeByDay: StudyTimeByDay[];
  studyTimeBySubject: StudyTimeBySubject[];
  tasksCompleted: number;
  tasksTotal: number;
  mostOpenedDocuments: MostOpenedDocument[];
  currentStreakDays: number;
}

export interface HomeSummary {
  pendingTasks: StudyTask[];
  upcomingEvents: AcademicEvent[];
  recentSubjects: Subject[];
  recentDocuments: DocumentItem[];
  weeklyStudySeconds: number;
  weeklyGoalSeconds: number;
}

// ---- Monitor del equipo ----
// Todas estas métricas se leen en local, se muestran en pantalla y no se guardan ni se envían
// a ningún servicio externo.
//
// Están separadas en tres grupos según lo que cuesta obtenerlas, porque de ahí sale el ritmo al
// que cada pantalla puede pedirlas:
//   · SystemSnapshot  — solo APIs de Node y Electron, ~1 ms. Se puede pedir cada segundo.
//   · SystemSample    — obliga a lanzar una utilidad del sistema, ~500 ms. Solo las pantallas
//                       que de verdad lo muestran, y a un ritmo más lento.
//   · SystemReport    — datos que no cambian mientras la aplicación está abierta. Una sola vez.

export interface SystemInfo {
  /** Nombre legible del sistema operativo, p. ej. "Windows 11 Pro". */
  osName: string;
  osRelease: string;
  arch: string;
  hostname: string;
  cpuModel: string;
  /** Número de núcleos lógicos (hilos) que expone el sistema. */
  cpuCount: number;
  /** Frecuencia declarada por el sistema en MHz, o null si no la informa. */
  cpuSpeedMhz: number | null;
}

export interface SystemCpu {
  /** null en la primera muestra, cuando todavía no hay dos lecturas que comparar. */
  usagePercent: number | null;
  /** Uso de cada núcleo lógico, en el mismo orden que los enumera el sistema. */
  perCorePercent: number[] | null;
}

export interface SystemMemory {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usagePercent: number;
}

export interface SystemDisk {
  /** Raíz de la unidad o punto de montaje, p. ej. "C:\\" o "/". */
  mount: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usagePercent: number;
}

export type NetworkKind = 'wifi' | 'ethernet' | 'other';

export interface SystemNetwork {
  /** Nombre del adaptador activo, p. ej. "Wi-Fi" o "Ethernet". */
  interfaceName: string | null;
  /** Deducido del nombre del adaptador; null si no se reconoce. */
  kind: NetworkKind | null;
  /** Dirección del equipo dentro de su propia red. Nunca sale de aquí. */
  localIp: string | null;
  /** null cuando la plataforma no expone contadores de bytes, o en la primera muestra. */
  downloadBytesPerSecond: number | null;
  uploadBytesPerSecond: number | null;
  /** Bytes acumulados desde que se abrió la aplicación. */
  sessionReceivedBytes: number | null;
  sessionSentBytes: number | null;
}

export interface SystemDisplay {
  id: number;
  width: number;
  height: number;
  scaleFactor: number;
  /** Hz, o null si el sistema no lo informa. */
  refreshRate: number | null;
  primary: boolean;
}

export interface SystemSnapshot {
  info: SystemInfo;
  cpu: SystemCpu;
  memory: SystemMemory;
  disks: SystemDisk[];
  network: SystemNetwork;
  uptimeSeconds: number;
  /** null = no se ha podido determinar si el equipo tiene batería. */
  hasBattery: boolean | null;
  sampledAt: string;
}

export interface SystemProcess {
  pid: number;
  name: string;
  /** null hasta que hay dos muestras seguidas del mismo proceso. */
  cpuPercent: number | null;
  memoryBytes: number;
  /** Lectura + escritura en bytes/s. null donde la plataforma no lo expone. */
  diskBytesPerSecond: number | null;
}

export interface SystemDiskActivity {
  readBytesPerSecond: number | null;
  writeBytesPerSecond: number | null;
}

export interface SystemGpuLoad {
  /** Uso del motor 3D en porcentaje, o null si no puede medirse de forma fiable. */
  usagePercent: number | null;
  dedicatedMemoryBytes: number | null;
}

/** Muestra cara: obliga a lanzar una utilidad del sistema (~500 ms en Windows). */
export interface SystemSample {
  processes: SystemProcess[];
  disk: SystemDiskActivity;
  gpu: SystemGpuLoad;
  /** Memoria usada como caché de archivos. null donde el sistema no lo expone. */
  memoryCacheBytes: number | null;
  sampledAt: string;
}

/** Datos de batería obtenidos en el renderer con la API estándar del navegador. */
export interface BatteryStatus {
  /** Carga actual entre 0 y 1. */
  level: number;
  charging: boolean;
  chargingSecondsLeft: number | null;
  dischargingSecondsLeft: number | null;
}

// ---- Informe del equipo (una sola consulta por sesión) ----

export interface SystemVolumeInfo {
  /** Coincide con SystemDisk.mount para poder cruzarlos. */
  mount: string;
  label: string | null;
  fileSystem: string | null;
  /** "Fixed", "Removable", "Network"… tal como lo clasifica el sistema. */
  driveType: string | null;
  /** "SSD", "HDD"… null si no se puede saber. */
  mediaType: string | null;
  busType: string | null;
  model: string | null;
}

export interface SystemAntivirus {
  name: string;
  /** null = el sistema informa del producto pero no de su estado. */
  enabled: boolean | null;
  upToDate: boolean | null;
  updatedAt: string | null;
}

export interface SystemSecurity {
  /** Vacío si la plataforma no expone un centro de seguridad consultable. */
  antivirus: SystemAntivirus[];
  firewall: { profile: string; enabled: boolean }[];
}

export interface SystemGpuInfo {
  name: string;
  driverVersion: string | null;
  resolution: string | null;
  refreshHz: number | null;
}

export interface SystemHardware {
  manufacturer: string | null;
  model: string | null;
  baseboard: string | null;
  bios: string | null;
  /** Núcleos físicos, frente a SystemInfo.cpuCount que son los lógicos. */
  cpuCores: number | null;
  cpuMaxMhz: number | null;
  gpus: SystemGpuInfo[];
  memoryModules: { capacityBytes: number; speedMhz: number | null; manufacturer: string | null }[];
  audioDevices: string[];
  displays: SystemDisplay[];
}

export interface SystemReport {
  hardware: SystemHardware;
  security: SystemSecurity;
  volumes: SystemVolumeInfo[];
  /** Puerta de enlace y red Wi-Fi actuales. Solo para mostrarlas aquí. */
  gateway: string | null;
  ssid: string | null;
  /** Explicaciones en lenguaje claro de lo que no ha podido leerse en este equipo. */
  notes: string[];
}

/** Espacio que ocupa Nexus Study en el disco. Se calcula solo cuando se pide. */
export interface SystemStorageUsage {
  dataDir: string;
  documentsBytes: number;
  databaseBytes: number;
  otherBytes: number;
  documentCount: number;
}

// ---- Acciones rápidas ----
// El renderer solo puede pedir un identificador de esta lista; nunca un comando.

export interface SystemQuickAction {
  id: string;
  label: string;
  /** Qué abrirá exactamente, para mostrarlo antes de pulsar. */
  description: string;
  icon: string;
}

export interface SystemLatency {
  /** Qué se ha medido, para que quede claro que no se contacta con ningún servicio externo. */
  target: string;
  averageMs: number | null;
  error?: string;
}

// ---- Inteligencia artificial ----
// Dos mundos distintos, y la interfaz no los mezcla:
//   · Asistentes (Antigravity, Claude, Codex…): aplicaciones instaladas en el equipo. Nexus solo
//     comprueba si están y las abre; la conversación ocurre dentro de cada aplicación, con su
//     propia cuenta y sus propios servidores. Nexus no lee su configuración ni sus datos.
//   · Modelos locales (Ollama): se ejecutan en este ordenador. Nexus habla con ellos solo a través
//     de 127.0.0.1, así que las conversaciones no salen del equipo.

export interface AssistantInfo {
  id: string;
  name: string;
  vendor: string;
  description: string;
  /** cloud: responde desde los servidores del proveedor. local: se ejecuta en este equipo. */
  runs: 'cloud' | 'local';
  /** app: abre la aplicación. terminal: abre una consola en una carpeta que elige el usuario. */
  launch: 'app' | 'terminal';
  installed: boolean;
}

export interface OllamaModel {
  name: string;
  sizeBytes: number;
  family: string | null;
  parameterSize: string | null;
  quantization: string | null;
  contextLength: number | null;
  /** Lo que el modelo declara saber hacer: "completion", "tools", "vision", "thinking"… */
  capabilities: string[];
  modifiedAt: string | null;
}

/** Un modelo cargado ahora mismo en memoria. */
export interface OllamaRunningModel {
  name: string;
  sizeBytes: number;
  /** Parte del modelo que está en la memoria de la gráfica. */
  vramBytes: number;
  expiresAt: string | null;
}

export interface OllamaStatus {
  /** false si Ollama no está instalado o no está en marcha. */
  reachable: boolean;
  version: string | null;
  models: OllamaModel[];
  running: OllamaRunningModel[];
}

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  /** Solo para modelos con capacidad "thinking": pide su razonamiento por separado. */
  think?: boolean;
  /** 0–2. Sin valor, el modelo usa el suyo por defecto. */
  temperature?: number;
  /** Cuánto se queda el modelo en memoria tras responder. Sin valor, lo que diga Ollama (5 min). */
  keepAlive?: KeepAlive;
}

/** unload: se libera nada más responder · forever: se queda cargado hasta liberarlo a mano. */
export type KeepAlive = 'unload' | '5m' | '30m' | 'forever';

export interface ChatStats {
  promptTokens: number | null;
  outputTokens: number | null;
  totalMs: number | null;
  /** Tiempo que tardó en cargarse el modelo en memoria; alto la primera vez. */
  loadMs: number | null;
  tokensPerSecond: number | null;
}

/** Eventos que el proceso principal envía mientras responde un modelo local. */
export type ChatEvent =
  | { requestId: string; type: 'delta'; content: string; thinking: string }
  | { requestId: string; type: 'done'; stats: ChatStats }
  | { requestId: string; type: 'error'; message: string }
  | { requestId: string; type: 'aborted' };

// ---- Agentes: conversar con Claude y Codex desde Nexus ----
// Nexus ejecuta la herramienta de línea de órdenes de cada agente en modo no interactivo. Al ser la
// misma herramienta que el usuario ya usa, carga su cuenta, sus plugins, skills, servidores MCP,
// hooks y agentes sin que Nexus tenga que leer ni copiar nada. De Antigravity se usa su agente de
// línea de órdenes (agy), el mismo que lanza su editor.

export type AgentEngine = 'claude' | 'codex' | 'antigravity';
export type AgentEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
/** read: solo leer y planificar · edit: puede editar archivos de la carpeta · auto: decide su clasificador. */
export type AgentPermission = 'read' | 'edit' | 'auto';

export interface AgentEngineInfo {
  id: AgentEngine;
  name: string;
  vendor: string;
  installed: boolean;
  version: string | null;
  canChat: boolean;
  note: string | null;
}

/** Lo que el agente tenía cargado la última vez que se habló con él desde Nexus. */
export interface AgentCapabilities {
  engine: AgentEngine;
  model: string | null;
  version: string | null;
  plugins: { name: string; version: string | null; source: string | null }[];
  skills: string[];
  slashCommands: string[];
  mcpServers: { name: string; status: string; source: string | null }[];
  agents: string[];
  toolsCount: number;
  updatedAt: string;
}

export interface AgentRequest {
  engine: AgentEngine;
  prompt: string;
  /** Carpeta de trabajo. Solo se aceptan la de Nexus y las elegidas con el diálogo del sistema. */
  folder: string;
  /** Alias o nombre del modelo; vacío = el predeterminado de la configuración del agente. */
  model?: string;
  effort?: AgentEffort;
  permission?: AgentPermission;
  /** Instrucciones extra que se añaden a las del agente (por ejemplo, las del modo de trabajo). */
  systemPrompt?: string;
  /** Sesión (Claude) o hilo (Codex) que continuar, para que recuerde la conversación. */
  resumeId?: string;
}

export type AgentEvent =
  | { requestId: string; type: 'session'; sessionId: string; model: string | null }
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'tool'; name: string; detail: string }
  | { requestId: string; type: 'notice'; text: string }
  | {
      requestId: string;
      type: 'done';
      costUsd: number | null;
      durationMs: number | null;
      inputTokens: number | null;
      outputTokens: number | null;
      /** Texto final completo, por si alguna parte no llegó en streaming. */
      resultText: string | null;
    }
  | { requestId: string; type: 'error'; message: string }
  | { requestId: string; type: 'aborted' };

export interface AgentWorkspace {
  /** Carpeta propia de Nexus, para conversar sin abrir ningún proyecto. */
  defaultFolder: string;
  /** Carpetas que el usuario ha elegido alguna vez con el diálogo del sistema. */
  folders: string[];
}

// ---- Bloqueo de distracciones ----

export interface FocusBlockRequest {
  /** Nombres de programa sin .exe, en minúsculas (discord, steam…). */
  apps: string[];
  /** Dominios (youtube.com) o nombres de sitio (netflix). */
  sites: string[];
  minutes: number;
  /** pomodoro: lo arrancó la fase de concentración y se apaga con ella. */
  source?: 'manual' | 'pomodoro';
}

export type FocusBlockStatus =
  | { active: false }
  | {
      active: true;
      apps: string[];
      sites: string[];
      startedAt: number;
      until: number;
      source: 'manual' | 'pomodoro';
      /** Intentos bloqueados en esta sesión, por programa o sitio. */
      attempts: Record<string, number>;
    };

export type FocusBlockEvent =
  | { type: 'blocked'; kind: 'app' | 'site'; name: string }
  /** El programa no se deja cerrar: se ejecuta como administrador. */
  | { type: 'denied'; name: string }
  /** Se ha activado o detenido desde cualquier sitio (la pantalla o el Pomodoro). */
  | { type: 'changed' }
  /** Ha terminado solo; interrupted si fue antes de tiempo. */
  | { type: 'ended'; interrupted: boolean; attempts: number; source: 'manual' | 'pomodoro' };

/** Programa con ventana abierta que se puede bloquear. */
export interface OpenApp {
  name: string;
  label: string;
}

// ---- Actualizaciones de la aplicación ----

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'disabled-dev';

export interface UpdateStatus {
  state: UpdateState;
  /** Versión de la aplicación actualmente en ejecución. */
  currentVersion: string;
  /** Versión detectada como disponible o ya descargada, si aplica. */
  availableVersion?: string;
  /** Progreso de descarga (0-100), presente solo mientras state === 'downloading'. */
  percent?: number;
  releaseNotes?: string | null;
  /** Mensaje de error en lenguaje claro, listo para mostrar al usuario. */
  error?: string;
  lastCheckedAt?: string | null;
}
