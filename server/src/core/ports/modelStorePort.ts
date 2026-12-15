import type {
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
} from '@signature-harness/contracts';

export interface EngineBuildStorePort {
  listBuilds(): EngineBuild[];
  getBuild(id: string): EngineBuild | null;
  createBuild(id: string, input: EngineBuildCreate & { detectedVersion?: string }): EngineBuild;
  updateBuild(id: string, patch: EngineBuildUpdate & { detectedVersion?: string }): EngineBuild;
  deleteBuild(id: string): boolean;
}

export interface ModelProfileStorePort {
  listProfiles(): ModelProfile[];
  getProfile(id: string): ModelProfile | null;
  createProfile(id: string, input: ModelProfileCreate): ModelProfile;
  updateProfile(id: string, patch: ModelProfileUpdate): ModelProfile;
  deleteProfile(id: string): boolean;
}

export interface ManagedProcessRecord {
  pid: number;
  kind: string;
  startedAt: string;
}

export interface ManagedProcessStorePort {
  recordProcess(record: ManagedProcessRecord): void;
  removeProcess(pid: number): void;
  listProcesses(): ManagedProcessRecord[];
  clearProcesses(): void;
}

export interface ModelStorePort
  extends EngineBuildStorePort,
    ModelProfileStorePort,
    ManagedProcessStorePort {}
