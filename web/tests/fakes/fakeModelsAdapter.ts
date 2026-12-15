import { isBasaltLaunchConfig } from '@/core/domain/models';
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
import type {
  ModelCatalogPort,
  ModelHints,
  ModelLifecyclePort,
  ModelLogListener,
  ModelStatusListener,
} from '@/core/ports/modelsPort';

export class FakeModelsAdapter implements ModelCatalogPort, ModelLifecyclePort {
  private builds: EngineBuild[];
  private profiles: ModelProfile[];
  private status: ActiveModelStatus;
  private logs: ModelLogEntry[];
  private readonly defaultSearchDirs: string[];
  private readonly basaltInspections: Map<string, BasaltConfigInspection>;
  private readonly statusListeners = new Set<ModelStatusListener>();
  private readonly logListeners = new Set<ModelLogListener>();
  private counter = 0;

  constructor(options?: {
    builds?: EngineBuild[];
    profiles?: ModelProfile[];
    status?: ActiveModelStatus;
    logs?: ModelLogEntry[];
    defaultSearchDirs?: string[];
    basaltInspections?: Record<string, BasaltConfigInspection>;
  }) {
    this.builds = (options?.builds ?? []).map((b) => ({ ...b }));
    this.profiles = (options?.profiles ?? []).map((p) => structuredClone(p));
    this.status = options?.status ? { ...options.status } : { state: 'unloaded', generation: 0 };
    this.logs = (options?.logs ?? []).map((l) => ({ ...l }));
    this.defaultSearchDirs = options?.defaultSearchDirs ?? ['C:/AI/llama-cuda', 'C:/AI/basalt'];
    this.basaltInspections = new Map(Object.entries(options?.basaltInspections ?? {}));
  }

  async listBuilds(): Promise<EngineBuild[]> {
    return this.builds.map((b) => ({ ...b }));
  }

  async createBuild(input: EngineBuildCreate): Promise<EngineBuild> {
    this.counter += 1;
    const now = new Date().toISOString();
    const created: EngineBuild = {
      id: `build-${this.counter}`,
      name: input.name,
      runtimeType: input.runtimeType ?? 'llama-cpp',
      executablePath: input.executablePath,
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
    };
    this.builds.push(created);
    return { ...created };
  }

  async updateBuild(id: string, patch: EngineBuildUpdate): Promise<EngineBuild> {
    const idx = this.builds.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error(`Build "${id}" not found.`);
    const updated: EngineBuild = {
      ...this.builds[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.builds[idx] = updated;
    return { ...updated };
  }

  async deleteBuild(id: string): Promise<void> {
    this.builds = this.builds.filter((b) => b.id !== id);
  }

  async listProfiles(): Promise<ModelProfile[]> {
    return this.profiles.map((p) => structuredClone(p));
  }

  async createProfile(input: ModelProfileCreate): Promise<ModelProfile> {
    this.counter += 1;
    const now = new Date().toISOString();
    const primaryPath =
      input.ggufPath?.trim() ||
      (isBasaltLaunchConfig(input.config)
        ? (input.config.launchMode === 'config'
            ? input.config.configPath?.trim()
            : input.config.modelPath?.trim()) ?? ''
        : '');
    const created: ModelProfile = {
      id: `profile-${this.counter}`,
      name: input.name,
      buildId: input.buildId,
      ggufPath: primaryPath,
      mmprojPath: input.mmprojPath,
      config: structuredClone(input.config),
      createdAt: now,
      updatedAt: now,
    };
    this.profiles.push(created);
    return structuredClone(created);
  }

  async updateProfile(id: string, patch: ModelProfileUpdate): Promise<ModelProfile> {
    const idx = this.profiles.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error(`Profile "${id}" not found.`);
    const prev = this.profiles[idx];
    const updated: ModelProfile = {
      ...prev,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.buildId !== undefined ? { buildId: patch.buildId } : {}),
      ...(patch.ggufPath !== undefined ? { ggufPath: patch.ggufPath } : {}),
      ...(patch.mmprojPath !== undefined
        ? { mmprojPath: patch.mmprojPath ?? undefined }
        : {}),
      ...(patch.config !== undefined ? { config: structuredClone(patch.config) } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.profiles[idx] = updated;
    return structuredClone(updated);
  }

  async duplicateProfile(id: string, name?: string): Promise<ModelProfile> {
    const src = this.profiles.find((p) => p.id === id);
    if (!src) throw new Error(`Profile "${id}" not found.`);
    return this.createProfile({
      name: name ?? `${src.name} (Copy)`,
      buildId: src.buildId,
      ggufPath: src.ggufPath,
      mmprojPath: src.mmprojPath,
      config: structuredClone(src.config),
    });
  }

  async deleteProfile(id: string): Promise<void> {
    this.profiles = this.profiles.filter((p) => p.id !== id);
  }

  async scanDirectory(directory: string): Promise<ModelScanResult> {
    return {
      directory,
      builds: [
        {
          name: 'llama-b12627-cuda13.5',
          runtimeType: 'llama-cpp',
          executablePath: `${directory}/llama-server.exe`,
          alreadyRegistered: false,
        },
      ],
      ggufs: [
        {
          name: 'Qwen3.8-27B-IQ4_XS',
          path: `${directory}/Qwen3.8-27B-IQ4_XS.gguf`,
          kind: 'model',
          shardCount: 1,
          totalBytes: 15_000_000_000,
        },
      ],
      basaltArtifacts: [
        {
          name: 'basalt_config.json',
          path: `${directory}/basalt_config.json`,
          kind: 'config',
          totalBytes: 256,
        },
      ],
    };
  }

  async inspectBasaltConfig(configPath: string): Promise<BasaltConfigInspection> {
    const existing = this.basaltInspections.get(configPath);
    if (existing) {
      return structuredClone(existing);
    }
    return {
      configPath,
      version: 2,
      port: 8080,
      models: [
        {
          alias: 'qwen4',
          modelPath: 'C:/Models/Qwen4-35B-A3B-NVFP4.basalt',
          contextWindow: 128768,
          kv: 'int8',
          gpu: '0',
          vision: 'dynamic',
        },
      ],
    };
  }

  async getHints(): Promise<ModelHints> {
    return {
      defaultSearchDirs: [...this.defaultSearchDirs],
      runtimeTypes: ['llama-cpp', 'basalt'],
    };
  }

  async getStatus(): Promise<{ status: ActiveModelStatus; logs: ModelLogEntry[] }> {
    return { status: { ...this.status }, logs: [...this.logs] };
  }

  async loadProfile(profileId: string): Promise<ActiveModelStatus> {
    const profile = this.profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error(`Profile "${profileId}" not found.`);
    const build = this.builds.find((b) => b.id === profile.buildId);
    const cfg = profile.config;
    const basalt = isBasaltLaunchConfig(cfg) ? cfg : null;
    const runtimeType = build?.runtimeType ?? (basalt ? 'basalt' : 'llama-cpp');
    const port =
      basalt && cfg.portMode === 'fixed' && cfg.fixedPort
        ? cfg.fixedPort
        : 8081;
    const baseUrl = `http://127.0.0.1:${port}`;
    this.status = {
      state: 'loaded',
      profileId: profile.id,
      profileName: profile.name,
      apiModelId: basalt ? (basalt.alias?.trim() || profile.id) : profile.id,
      buildId: profile.buildId,
      buildName: build?.name ?? runtimeType,
      runtimeType,
      baseUrl,
      ...(basalt ? { consoleUrl: baseUrl } : {}),
      port,
      pid: 4242,
      contextWindow: cfg.contextWindow,
      maxTokens: cfg.maxTokens,
      reasoning: cfg.reasoning,
      supportsVision: basalt
        ? Boolean(basalt.vision && basalt.vision !== 'off')
        : Boolean(profile.mmprojPath),
      generation: this.status.generation + 1,
      startedAt: new Date().toISOString(),
    };
    const logEntry: ModelLogEntry = {
      timestamp: new Date().toISOString(),
      stream: 'system',
      line: `Loaded ${profile.name}`,
    };
    this.logs.push(logEntry);
    for (const l of this.statusListeners) l({ ...this.status });
    for (const l of this.logListeners) l(logEntry);
    return { ...this.status };
  }

  async unloadActive(): Promise<ActiveModelStatus> {
    this.status = { state: 'unloaded', generation: this.status.generation + 1 };
    for (const l of this.statusListeners) l({ ...this.status });
    return { ...this.status };
  }

  subscribeStatus(listener: ModelStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  subscribeLogs(listener: ModelLogListener): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }
}
