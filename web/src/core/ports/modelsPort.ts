import type {
  ActiveModelStatus,
  BasaltConfigInspection,
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  ModelLogEntry,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
  ModelScanResult,
} from '@/core/domain/models';

export interface ModelHints {
  defaultSearchDirs: string[];
  runtimeTypes: string[];
}

export interface ModelCatalogPort {
  listBuilds(): Promise<EngineBuild[]>;
  createBuild(input: EngineBuildCreate): Promise<EngineBuild>;
  updateBuild(id: string, patch: EngineBuildUpdate): Promise<EngineBuild>;
  deleteBuild(id: string): Promise<void>;
  listProfiles(): Promise<ModelProfile[]>;
  createProfile(input: ModelProfileCreate): Promise<ModelProfile>;
  updateProfile(id: string, patch: ModelProfileUpdate): Promise<ModelProfile>;
  duplicateProfile(id: string, name?: string): Promise<ModelProfile>;
  deleteProfile(id: string): Promise<void>;
  scanDirectory(directory: string): Promise<ModelScanResult>;
  inspectBasaltConfig(configPath: string): Promise<BasaltConfigInspection>;
  getHints(): Promise<ModelHints>;
}

export type ModelStatusListener = (status: ActiveModelStatus) => void;
export type ModelLogListener = (entry: ModelLogEntry) => void;

export interface ModelLifecyclePort {
  getStatus(): Promise<{ status: ActiveModelStatus; logs: ModelLogEntry[] }>;
  loadProfile(profileId: string): Promise<ActiveModelStatus>;
  unloadActive(): Promise<ActiveModelStatus>;
  subscribeStatus(listener: ModelStatusListener): () => void;
  subscribeLogs(listener: ModelLogListener): () => void;
}
