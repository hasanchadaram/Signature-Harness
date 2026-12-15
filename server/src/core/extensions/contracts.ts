import type { ManagedModelResidency } from '@signature-harness/contracts';
import type { RuntimeEventBus } from '../events/eventBus.js';
import type { ModelRuntimeAdapter } from '../ports/runtimePort.js';
import type { RouteRegistrar, WsCommandRegistrar } from '../ports/transportPort.js';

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
