import crypto from 'node:crypto';
import type {
  ActiveModelStatus,
  BasaltConfigInspection,
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  ManagedModelResidency,
  ModelLogEntry,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
  ModelScanResult,
} from '@signature-harness/contracts';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors.js';
import type { RuntimeEventBus } from '../../core/events/eventBus.js';
import type { ResidencyProvider } from '../../core/extensions/contracts.js';
import type { ModelStorePort } from '../../core/ports/modelStorePort.js';
import {
  isConfigInspectableRuntimeAdapter,
  type ActiveModelCoordinatorPort,
  type ModelDirectoryScannerPort,
  type ModelRuntimeAdapter,
  type ProcessTreeController,
  type RunningModelHandle,
} from '../../core/ports/runtimePort.js';
import type { GpuTelemetryPort } from '../../core/ports/vramPort.js';

const MAX_LOG_LINES = 200;

export class ModelLifecycleService implements ActiveModelCoordinatorPort, ResidencyProvider {
  readonly id = 'models';

  private readonly store: ModelStorePort;
  private readonly runtimeRegistry: { get(type: string): ModelRuntimeAdapter | undefined };
  private readonly scanner: ModelDirectoryScannerPort;
  private readonly processTree: ProcessTreeController;
  private readonly gpuTelemetry: GpuTelemetryPort;
  private readonly eventBus: RuntimeEventBus;
  private readonly getBusyReason: () => string | null;

  private activeHandle: RunningModelHandle | null = null;
  private status: ActiveModelStatus = { state: 'unloaded', generation: 0 };
  private logs: ModelLogEntry[] = [];
  private loadAbort: AbortController | null = null;
  private operationQueue: Promise<unknown> = Promise.resolve();
  private readonly recordedPids = new Set<number>();

  constructor(deps: {
    store: ModelStorePort;
    runtimeRegistry: { get(type: string): ModelRuntimeAdapter | undefined };
    scanner: ModelDirectoryScannerPort;
    processTree: ProcessTreeController;
    gpuTelemetry: GpuTelemetryPort;
    eventBus: RuntimeEventBus;
    getBusyReason: () => string | null;
  }) {
    this.store = deps.store;
    this.runtimeRegistry = deps.runtimeRegistry;
    this.scanner = deps.scanner;
    this.processTree = deps.processTree;
    this.gpuTelemetry = deps.gpuTelemetry;
    this.eventBus = deps.eventBus;
    this.getBusyReason = deps.getBusyReason;
  }

  async recoverOrphanProcesses(): Promise<void> {
    const stale = this.store.listProcesses();
    for (const proc of stale) {
      if (this.processTree.isAlive(proc.pid)) {
        await this.processTree.killTree(proc.pid);
      }
      this.store.removeProcess(proc.pid);
    }
  }

  listBuilds(): EngineBuild[] {
    return this.store.listBuilds();
  }

  async createBuild(input: EngineBuildCreate): Promise<EngineBuild> {
    const runtimeType = input.runtimeType ?? 'llama-cpp';
    const adapter = this.runtimeRegistry.get(runtimeType);
    if (!adapter) {
      throw new ValidationError(`Unsupported runtime type: ${runtimeType}`);
    }
    const probe = await adapter.validateBuild(input.executablePath);
    if (!probe.valid) {
      throw new ValidationError(probe.error ?? 'Invalid build executable.');
    }
    return this.store.createBuild(crypto.randomUUID(), {
      ...input,
      runtimeType,
      detectedVersion: probe.detectedVersion,
    });
  }

  async updateBuild(id: string, patch: EngineBuildUpdate): Promise<EngineBuild> {
    const existing = this.store.getBuild(id);
    if (!existing) throw new NotFoundError(`Build "${id}" not found.`);
    let detectedVersion: string | undefined;
    if (patch.executablePath !== undefined) {
      const adapter = this.runtimeRegistry.get(existing.runtimeType);
      if (!adapter) {
        throw new ValidationError(`Unsupported runtime type: ${existing.runtimeType}`);
      }
      const probe = await adapter.validateBuild(patch.executablePath);
      if (!probe.valid) {
        throw new ValidationError(probe.error ?? 'Invalid build executable.');
      }
      detectedVersion = probe.detectedVersion;
    }
    return this.store.updateBuild(id, { ...patch, detectedVersion });
  }

  deleteBuild(id: string): void {
    if (this.activeHandle?.buildId === id) {
      throw new ConflictError('Unload the active model before deleting its engine build.');
    }
    if (!this.store.deleteBuild(id)) {
      throw new NotFoundError(`Build "${id}" not found.`);
    }
  }

  listProfiles(): ModelProfile[] {
    return this.store.listProfiles();
  }

  createProfile(input: ModelProfileCreate): ModelProfile {
    const build = this.store.getBuild(input.buildId);
    if (!build) {
      throw new NotFoundError(`Engine build "${input.buildId}" not found.`);
    }
    const adapter = this.runtimeRegistry.get(build.runtimeType);
    if (!adapter) {
      throw new ValidationError(`No runtime adapter registered for "${build.runtimeType}".`);
    }
    const primaryPath = adapter.resolvePrimaryPath
      ? adapter.resolvePrimaryPath(input.ggufPath, input.config)
      : (input.ggufPath?.trim() ?? '');
    const candidate = {
      ggufPath: primaryPath,
      mmprojPath: input.mmprojPath,
      config: input.config,
    };
    adapter.validateProfile?.(candidate);
    return this.store.createProfile(crypto.randomUUID(), {
      ...input,
      ggufPath: primaryPath,
    });
  }

  updateProfile(id: string, patch: ModelProfileUpdate): ModelProfile {
    const existing = this.store.getProfile(id);
    if (!existing) throw new NotFoundError(`Model profile "${id}" not found.`);
    const targetBuildId = patch.buildId ?? existing.buildId;
    const build = this.store.getBuild(targetBuildId);
    if (!build) {
      throw new NotFoundError(`Engine build "${targetBuildId}" not found.`);
    }
    const adapter = this.runtimeRegistry.get(build.runtimeType);
    if (!adapter) {
      throw new ValidationError(`No runtime adapter registered for "${build.runtimeType}".`);
    }

    const nextConfig = patch.config ?? existing.config;
    const rawPath = patch.ggufPath !== undefined ? patch.ggufPath : existing.ggufPath;
    const nextPath = adapter.resolvePrimaryPath
      ? adapter.resolvePrimaryPath(rawPath, nextConfig)
      : rawPath.trim();
    const nextMmproj =
      patch.mmprojPath === null
        ? undefined
        : patch.mmprojPath !== undefined
          ? patch.mmprojPath
          : existing.mmprojPath;

    const candidate = {
      ggufPath: nextPath,
      mmprojPath: nextMmproj,
      config: nextConfig,
    };
    adapter.validateProfile?.(candidate);
    return this.store.updateProfile(id, {
      ...patch,
      ...(nextPath !== existing.ggufPath ? { ggufPath: nextPath } : {}),
    });
  }

  async inspectBasaltConfig(configPath: string): Promise<BasaltConfigInspection> {
    const adapter = this.runtimeRegistry.get('basalt');
    if (!isConfigInspectableRuntimeAdapter(adapter)) {
      throw new ValidationError(
        'Basalt config inspection is not supported by the registered runtime adapters.',
      );
    }
    return adapter.inspectConfig(configPath) as Promise<BasaltConfigInspection>;
  }

  duplicateProfile(id: string, newName?: string): ModelProfile {
    const source = this.store.getProfile(id);
    if (!source) throw new NotFoundError(`Model profile "${id}" not found.`);
    return this.store.createProfile(crypto.randomUUID(), {
      name: newName?.trim() || `${source.name} (Copy)`,
      buildId: source.buildId,
      ggufPath: source.ggufPath,
      mmprojPath: source.mmprojPath,
      config: structuredClone(source.config),
    });
  }

  deleteProfile(id: string): void {
    if (this.activeHandle?.profileId === id || this.status.profileId === id) {
      throw new ConflictError('Unload the active model before deleting its profile.');
    }
    if (!this.store.deleteProfile(id)) {
      throw new NotFoundError(`Model profile "${id}" not found.`);
    }
  }

  async scanDirectory(directory: string): Promise<ModelScanResult> {
    const registered = new Set(this.store.listBuilds().map((b) => b.executablePath));
    return this.scanner.scanDirectory(directory, registered);
  }

  getActiveStatus(): ActiveModelStatus {
    return { ...this.status };
  }

  getLogs(): ModelLogEntry[] {
    return [...this.logs];
  }

  loadProfile(profileId: string): Promise<ActiveModelStatus> {
    return this.enqueue(async () => {
      const busy = this.getBusyReason();
      if (busy) {
        throw new ConflictError(busy);
      }
      const profile = this.store.getProfile(profileId);
      if (!profile) {
        throw new NotFoundError(`Model profile "${profileId}" not found.`);
      }
      const build = this.store.getBuild(profile.buildId);
      if (!build) {
        throw new NotFoundError(`Engine build "${profile.buildId}" not found.`);
      }
      const adapter = this.runtimeRegistry.get(build.runtimeType);
      if (!adapter) {
        throw new ValidationError(`No runtime adapter registered for "${build.runtimeType}".`);
      }

      if (this.activeHandle) {
        await this.performUnload();
      }

      const preview = adapter.describeProfile?.(profile) ?? {
        contextWindow: profile.config.contextWindow,
        maxTokens: profile.config.maxTokens,
        reasoning: profile.config.reasoning,
        supportsVision: Boolean(profile.mmprojPath?.trim()),
      };

      this.logs = [];
      this.setStatus({
        state: 'loading',
        profileId: profile.id,
        profileName: profile.name,
        buildId: build.id,
        buildName: build.name,
        runtimeType: build.runtimeType,
        contextWindow: preview.contextWindow,
        maxTokens: preview.maxTokens,
        reasoning: preview.reasoning,
        supportsVision: preview.supportsVision,
        generation: this.status.generation + 1,
      });

      const controller = new AbortController();
      this.loadAbort = controller;

      try {
        const handle = await adapter.load(profile, build, {
          signal: controller.signal,
          onLog: (entry) => this.pushLog(entry),
        });
        this.activeHandle = handle;
        this.recordedPids.clear();
        for (const pid of adapter.getTrackedPids(handle)) {
          this.recordedPids.add(pid);
          this.store.recordProcess({ pid, kind: build.runtimeType, startedAt: handle.startedAt });
        }
        return this.setStatus({
          state: 'loaded',
          profileId: handle.profileId,
          profileName: handle.profileName,
          apiModelId: handle.apiModelId ?? handle.profileId,
          buildId: handle.buildId,
          buildName: handle.buildName,
          runtimeType: handle.runtimeType,
          baseUrl: handle.baseUrl,
          ...(handle.consoleUrl ? { consoleUrl: handle.consoleUrl } : {}),
          port: handle.port,
          pid: handle.pid,
          contextWindow: handle.contextWindow,
          maxTokens: handle.maxTokens,
          reasoning: handle.reasoning,
          supportsVision: handle.supportsVision,
          generation: this.status.generation + 1,
          startedAt: handle.startedAt,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load model.';
        this.pushLog({ timestamp: new Date().toISOString(), stream: 'system', line: `ERROR: ${message}` });
        this.setStatus({
          state: 'error',
          profileId: profile.id,
          profileName: profile.name,
          buildId: build.id,
          buildName: build.name,
          runtimeType: build.runtimeType,
          generation: this.status.generation + 1,
          error: message,
        });
        throw err;
      } finally {
        this.loadAbort = null;
      }
    });
  }

  unloadActive(): Promise<ActiveModelStatus> {
    return this.enqueue(async () => {
      const busy = this.getBusyReason();
      if (busy) {
        throw new ConflictError(busy);
      }
      if (this.loadAbort) {
        this.loadAbort.abort();
      }
      return this.performUnload();
    });
  }

  async shutdown(): Promise<void> {
    if (this.loadAbort) {
      this.loadAbort.abort();
    }
    await this.enqueue(() => this.performUnload());
  }

  async listResidencies(vramByPid?: ReadonlyMap<number, number>): Promise<ManagedModelResidency[]> {
    const handle = this.activeHandle;
    if (!handle) {
      if (this.status.state === 'loading' && this.status.profileId) {
        return [
          {
            id: this.status.profileId,
            modelName: this.status.profileName ?? this.status.profileId,
            backend: this.status.runtimeType ?? 'llama-cpp',
            role: 'Local LLM',
            vramMib: 0,
            state: 'loading',
            initiatedByHarness: true,
            canUnload: false,
            unloadBlockedReason: 'Model is currently loading.',
            loadedAt: new Date().toISOString(),
          },
        ];
      }
      return [];
    }

    const adapter = this.runtimeRegistry.get(handle.runtimeType);
    const pids = adapter ? adapter.getTrackedPids(handle) : [handle.pid];
    let vramMib = 0;
    if (vramByPid) {
      for (const pid of pids) {
        vramMib += vramByPid.get(pid) ?? 0;
      }
    } else {
      const pidSet = new Set(pids);
      const telemetry = await this.gpuTelemetry.readTelemetry();
      vramMib = telemetry.processes
        .filter((proc) => pidSet.has(proc.pid))
        .reduce((sum, proc) => sum + proc.usedMib, 0);
    }

    const busyReason = this.getBusyReason();
    const state = this.status.state === 'unloading' ? 'unloading' : busyReason ? 'busy' : 'idle';

    return [
      {
        id: handle.profileId,
        modelName: handle.profileName,
        backend: `${handle.runtimeType} (${handle.buildName})`,
        role: 'Local LLM',
        vramMib,
        state,
        initiatedByHarness: true,
        canUnload: state === 'idle',
        ...(busyReason ? { unloadBlockedReason: busyReason } : {}),
        loadedAt: handle.startedAt,
      },
    ];
  }

  async unloadModel(modelId: string): Promise<boolean> {
    if (this.activeHandle?.profileId !== modelId) {
      return false;
    }
    await this.unloadActive();
    return true;
  }

  async unloadAllIdle(): Promise<number> {
    if (!this.activeHandle) return 0;
    if (this.getBusyReason()) return 0;
    await this.unloadActive();
    return 1;
  }

  private async performUnload(): Promise<ActiveModelStatus> {
    const handle = this.activeHandle;
    if (!handle) {
      return this.setStatus({
        state: 'unloaded',
        generation: this.status.generation + 1,
      });
    }

    this.setStatus({
      ...this.status,
      state: 'unloading',
      generation: this.status.generation + 1,
    });

    const adapter = this.runtimeRegistry.get(handle.runtimeType);
    const pids = new Set<number>(this.recordedPids);
    for (const pid of adapter ? adapter.getTrackedPids(handle) : [handle.pid]) {
      pids.add(pid);
    }
    try {
      if (adapter) {
        await adapter.unload(handle);
      } else {
        await this.processTree.killTree(handle.pid);
      }
    } finally {
      for (const pid of pids) {
        this.store.removeProcess(pid);
      }
      this.recordedPids.clear();
      this.activeHandle = null;
    }

    this.pushLog({
      timestamp: new Date().toISOString(),
      stream: 'system',
      line: `Unloaded ${handle.profileName} (pid ${handle.pid}).`,
    });

    return this.setStatus({
      state: 'unloaded',
      generation: this.status.generation + 1,
    });
  }

  private pushLog(entry: ModelLogEntry): void {
    this.logs.push(entry);
    if (this.logs.length > MAX_LOG_LINES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_LINES);
    }
    this.eventBus.emit('model.log', { entry });
  }

  private setStatus(next: ActiveModelStatus): ActiveModelStatus {
    this.status = next;
    const copy = { ...next };
    this.eventBus.emit('model.state', { status: copy });
    return copy;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.operationQueue.then(task, task);
    this.operationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}
