import type {
  ActiveModelStatus,
  BasaltConfigInspection,
  EngineBuild,
  ModelLaunchConfig,
  ModelLogEntry,
  ModelProfile,
  ModelScanResult,
} from '@signature-harness/contracts';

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
  load(profile: ModelProfile, build: EngineBuild, hooks: RuntimeLoadHooks): Promise<RunningModelHandle>;
  unload(handle: RunningModelHandle): Promise<void>;
  healthCheck(handle: RunningModelHandle): Promise<boolean>;
  getTrackedPids(handle: RunningModelHandle): number[];
}

/**
 * Optional capability interface for runtimes that can inspect an external config file.
 */
export interface ConfigInspectableRuntimeAdapter<TInspection = unknown> {
  inspectConfig(configPath: string): Promise<TInspection>;
}

export type BasaltConfigInspectableAdapter =
  ConfigInspectableRuntimeAdapter<BasaltConfigInspection>;

export function isConfigInspectableRuntimeAdapter(
  adapter: ModelRuntimeAdapter | undefined,
): adapter is ModelRuntimeAdapter & ConfigInspectableRuntimeAdapter {
  return (
    adapter !== undefined &&
    'inspectConfig' in adapter &&
    typeof (adapter as Partial<ConfigInspectableRuntimeAdapter>).inspectConfig === 'function'
  );
}

export interface ActiveModelCoordinatorPort {
  getActiveStatus(): ActiveModelStatus;
  getLogs(): ModelLogEntry[];
  loadProfile(profileId: string): Promise<ActiveModelStatus>;
  unloadActive(): Promise<ActiveModelStatus>;
}

export interface ProcessTreeController {
  killTree(pid: number): Promise<void>;
  isAlive(pid: number): boolean;
  listTreePids?(rootPid: number): Promise<number[]>;
}

export interface ModelDirectoryScannerPort {
  scanDirectory(directory: string, registeredBuildPaths: ReadonlySet<string>): Promise<ModelScanResult>;
}
