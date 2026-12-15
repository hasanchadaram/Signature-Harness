export type KnownRuntimeType = 'llama-cpp' | 'basalt';

export type LlamaCacheType = 'f16' | 'bf16' | 'q8_0' | 'q5_1' | 'q5_0' | 'q4_1' | 'q4_0';

export type PortMode = 'auto' | 'fixed';

export type BasaltLaunchMode = 'model' | 'config';

export type BasaltKvType = 'fp16' | 'int8' | 'nvfp4' | 'k8v4' | 'k8v5' | 'fp8' | 'f32';

export type BasaltReasoningEffort = 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface LlamaLaunchConfig {
  runtimeType?: 'llama-cpp';
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  gpuLayers: number;
  flashAttn: boolean;
  cacheTypeK: LlamaCacheType;
  cacheTypeV: LlamaCacheType;
  parallelSlots: number;
  portMode: PortMode;
  fixedPort?: number;
  extraArgs: string[];
}

export interface BasaltLaunchConfig {
  runtimeType: 'basalt';
  launchMode: BasaltLaunchMode;
  modelPath?: string;
  configPath?: string;
  alias?: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  kv?: BasaltKvType;
  gpu?: string;
  vision?: string;
  maxRunning?: number;
  vramReserveMib?: number;
  ramReserveMib?: number;
  reasoningEffort?: BasaltReasoningEffort;
  openBrowser?: boolean;
  portMode: PortMode;
  fixedPort?: number;
  extraArgs: string[];
}

export type ModelLaunchConfig = LlamaLaunchConfig | BasaltLaunchConfig;

export interface EngineBuild {
  id: string;
  name: string;
  runtimeType: string;
  executablePath: string;
  detectedVersion?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EngineBuildCreate {
  name: string;
  runtimeType?: string;
  executablePath: string;
  notes?: string;
}

export interface EngineBuildUpdate {
  name?: string;
  executablePath?: string;
  notes?: string;
}

export interface ModelProfile {
  id: string;
  name: string;
  buildId: string;
  ggufPath: string;
  mmprojPath?: string;
  config: ModelLaunchConfig;
  createdAt: string;
  updatedAt: string;
}

export interface ModelProfileCreate {
  name: string;
  buildId: string;
  ggufPath?: string;
  mmprojPath?: string;
  config: ModelLaunchConfig;
}

export interface ModelProfileUpdate {
  name?: string;
  buildId?: string;
  ggufPath?: string;
  mmprojPath?: string | null;
  config?: ModelLaunchConfig;
}

export type ActiveModelState = 'unloaded' | 'loading' | 'loaded' | 'unloading' | 'error';

export interface ActiveModelStatus {
  state: ActiveModelState;
  profileId?: string;
  profileName?: string;
  apiModelId?: string;
  buildId?: string;
  buildName?: string;
  runtimeType?: string;
  baseUrl?: string;
  consoleUrl?: string;
  port?: number;
  pid?: number;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  supportsVision?: boolean;
  generation: number;
  startedAt?: string;
  error?: string;
}

export interface ScannedBuild {
  name: string;
  runtimeType: string;
  executablePath: string;
  alreadyRegistered: boolean;
}

export interface ScannedGguf {
  name: string;
  path: string;
  kind: 'model' | 'mmproj';
  shardCount: number;
  totalBytes: number;
}

export interface ScannedBasaltArtifact {
  name: string;
  path: string;
  kind: 'model' | 'config';
  totalBytes: number;
}

export interface ModelScanResult {
  directory: string;
  builds: ScannedBuild[];
  ggufs: ScannedGguf[];
  basaltArtifacts: ScannedBasaltArtifact[];
}

export interface BasaltConfigModelSummary {
  alias: string;
  modelPath: string;
  contextWindow?: number;
  kv?: string;
  gpu?: string;
  vision?: string;
  maxRunning?: number;
  vramReserveMib?: number;
  ramReserveMib?: number;
  reasoningEffort?: string;
}

export interface BasaltConfigInspection {
  configPath: string;
  version: number;
  port?: number;
  host?: string;
  openBrowser?: boolean;
  models: BasaltConfigModelSummary[];
}

export interface ModelLogEntry {
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system';
  line: string;
}
