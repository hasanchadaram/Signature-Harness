import type {
  BasaltConfigInspection,
  EngineBuild,
  ManagedModelResidency,
  ModelLaunchConfig,
  ModelLogEntry,
  ModelProfile,
  WsClientCommand,
  WsServerEvent,
} from '@signature-harness/contracts';
import type { RuntimeEventBus } from '../events/eventBus.js';

export interface HttpRequestLike {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
}

export interface HttpReplyLike {
  code(statusCode: number): HttpReplyLike;
  send(payload?: unknown): unknown;
}

export type HttpRouteHandler = (req: HttpRequestLike, reply: HttpReplyLike) => Promise<unknown> | unknown;

export interface RouteRegistrar {
  get(path: string, handler: HttpRouteHandler): void;
  post(path: string, handler: HttpRouteHandler): void;
  patch(path: string, handler: HttpRouteHandler): void;
  delete(path: string, handler: HttpRouteHandler): void;
}

export interface WsConnection {
  send(event: WsServerEvent): void;
  onClose(listener: () => void): void;
}

export type WsCommandHandler = (command: WsClientCommand, conn: WsConnection) => Promise<void> | void;

export interface WsCommandRegistrar {
  register<T extends WsClientCommand['type']>(
    type: T,
    handler: (command: Extract<WsClientCommand, { type: T }>, conn: WsConnection) => Promise<void> | void,
  ): void;
  broadcast(event: WsServerEvent): void;
  hasClients(): boolean;
}

export interface BuildProbeResult {
  valid: boolean;
  detectedVersion?: string;
  error?: string;
}

export interface RuntimeLoadHooks {
  onLog: (entry: ModelLogEntry) => void;
  signal: AbortSignal;
}

export interface RunningModelHandle {
  profileId: string;
  profileName: string;
  apiModelId?: string;
  buildId: string;
  buildName: string;
  runtimeType: string;
  port: number;
  baseUrl: string;
  consoleUrl?: string;
  pid: number;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  supportsVision: boolean;
  startedAt: string;
}

export interface ProfilePreviewMetadata {
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  supportsVision: boolean;
}

/**
 * Pluggable runtime backend contract (llama.cpp, Basalt, extensible to future local engines).
 */
export interface ModelRuntimeAdapter {
  readonly runtimeType: string;
  validateBuild(executablePath: string): Promise<BuildProbeResult>;
  validateProfile?(profile: Pick<ModelProfile, 'ggufPath' | 'mmprojPath' | 'config'>): void;
  describeProfile?(profile: ModelProfile): ProfilePreviewMetadata;
  resolvePrimaryPath?(explicitPath: string | undefined, config: ModelLaunchConfig): string;
  inspectConfig?(configPath: string): Promise<BasaltConfigInspection>;
  load(profile: ModelProfile, build: EngineBuild, hooks: RuntimeLoadHooks): Promise<RunningModelHandle>;
  unload(handle: RunningModelHandle): Promise<void>;
  healthCheck(handle: RunningModelHandle): Promise<boolean>;
  getTrackedPids(handle: RunningModelHandle): number[];
}

/**
 * Contributes harness-managed GPU model residencies and unload operations to the VRAM module.
 */
export interface ResidencyProvider {
  readonly id: string;
  listResidencies(vramByPid?: ReadonlyMap<number, number>): Promise<ManagedModelResidency[]>;
  unloadModel(modelId: string): Promise<boolean>;
  unloadAllIdle(): Promise<number>;
}

/**
 * Guards destructive model lifecycle transitions (load/unload) while runs are streaming.
 */
export interface BusyGuard {
  readonly id: string;
  busyReason(): string | null;
}

export interface ServerConfig {
  port: number;
  host: string;
  allowedHosts: string[];
  dataDir: string;
  dbPath: string;
  sessionDir: string;
  agentDir: string;
  defaultWorkspace: string;
  webDistDir: string;
  defaultSearchDirs: string[];
}

export interface ServerExtensionContext {
  readonly config: ServerConfig;
  readonly eventBus: RuntimeEventBus;
  readonly runtimeRegistry: {
    get(runtimeType: string): ModelRuntimeAdapter | undefined;
    listTypes(): string[];
  };
  registerResidencyProvider(provider: ResidencyProvider): void;
  getResidencyProviders(): readonly ResidencyProvider[];
  registerBusyGuard(guard: BusyGuard): void;
  getBusyReason(): string | null;
}

/**
 * Self-contained backend feature extension contract.
 */
export interface ServerExtensionModule {
  readonly id: string;
  readonly order: number;
  registerRoutes(routes: RouteRegistrar, ctx: ServerExtensionContext): void;
  registerWsHandlers?(ws: WsCommandRegistrar, ctx: ServerExtensionContext): void;
  getEngineExtensions?(): readonly string[];
  onStart?(ctx: ServerExtensionContext): Promise<void> | void;
  onStop?(): Promise<void> | void;
}
