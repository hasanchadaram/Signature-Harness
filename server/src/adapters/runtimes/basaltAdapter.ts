import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  BasaltConfigInspection,
  EngineBuild,
  ModelLaunchConfig,
  ModelProfile,
} from '@signature-harness/contracts';
import {
  buildBasaltServerArgs,
  isBasaltLaunchConfig,
  isBasaltVisionEnabled,
  validateBasaltLaunchConfig,
} from '../../core/domain/basaltArgs.js';
import { parseBasaltConfigJson } from '../../core/domain/basaltConfigParser.js';
import { NotFoundError, ServiceUnavailableError, ValidationError } from '../../core/errors.js';
import type {
  BasaltConfigInspectableAdapter,
  BuildProbeResult,
  ModelRuntimeAdapter,
  ProcessTreeController,
  ProfilePreviewMetadata,
  RunningModelHandle,
  RuntimeLoadHooks,
} from '../../core/ports/runtimePort.js';
import {
  allocateLoopbackPort,
  attachLineStream,
  classifyBuildProbeError,
  readBoundedUtf8File,
} from './runtimeUtils.js';

const execFileAsync = promisify(execFile);

const PID_CACHE_TTL_MS = 30_000;

interface BasaltHealthResponse {
  status?: string;
  loaded?: boolean;
  loading?: boolean;
  percent?: number | null;
  model?: string;
  max_context?: number;
  images?: boolean;
  loaded_models?: string[];
  message?: string;
}

interface BasaltModelsListResponse {
  data?: Array<{
    id?: string;
    context_length?: number;
    meta?: { n_ctx?: number };
    status?: string;
  }>;
}

interface TriggerLoadResult {
  ok: boolean;
  status?: number;
  error?: string;
}

export interface BasaltRuntimeAdapterOptions {
  startupTimeoutMs?: number;
  swapTimeoutMs?: number;
  pollIntervalMs?: number;
  fetchFn?: typeof fetch;
  spawnFn?: typeof spawn;
  probeVersionFn?: (exePath: string, cwd: string) => Promise<string | undefined>;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(targetPath);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function resolveBasaltInstallRoot(exePath: string): Promise<string | null> {
  const dir = path.dirname(exePath);
  if (await fileExists(path.join(dir, 'serve', 'server.py'))) {
    return dir;
  }
  const parent = path.dirname(dir);
  if (parent !== dir && (await fileExists(path.join(parent, 'serve', 'server.py')))) {
    return parent;
  }
  return null;
}

export class BasaltRuntimeAdapter implements ModelRuntimeAdapter, BasaltConfigInspectableAdapter {
  readonly runtimeType = 'basalt';
  private readonly processTree: ProcessTreeController;
  private readonly processes = new Map<number, ChildProcess>();
  private readonly activeRootPids = new Set<number>();
  private readonly pidCache = new Map<number, { pids: number[]; updatedAt: number }>();
  private readonly pendingPidRefreshes = new Map<number, Promise<number[]>>();
  private readonly startupTimeoutMs: number;
  private readonly swapTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly spawnFn: typeof spawn;
  private readonly probeVersionFn?: (exePath: string, cwd: string) => Promise<string | undefined>;

  constructor(processTree: ProcessTreeController, options: BasaltRuntimeAdapterOptions = {}) {
    this.processTree = processTree;
    this.startupTimeoutMs = options.startupTimeoutMs ?? 300_000;
    this.swapTimeoutMs = options.swapTimeoutMs ?? this.startupTimeoutMs;
    this.pollIntervalMs = options.pollIntervalMs ?? 350;
    this.fetchFn = options.fetchFn ?? fetch;
    this.spawnFn = options.spawnFn ?? spawn;
    this.probeVersionFn = options.probeVersionFn;
  }

  resolvePrimaryPath(explicitPath: string | undefined, config: ModelLaunchConfig): string {
    if (isBasaltLaunchConfig(config)) {
      const configured =
        config.launchMode === 'config' ? config.configPath?.trim() : config.modelPath?.trim();
      if (configured) {
        return configured;
      }
    }
    return explicitPath?.trim() ?? '';
  }

  async inspectConfig(configPath: string): Promise<BasaltConfigInspection> {
    const trimmed = configPath.trim();
    if (!trimmed) {
      throw new ValidationError('Basalt config path is required.');
    }
    const { resolvedPath, content } = await readBoundedUtf8File(trimmed);
    return parseBasaltConfigJson(content, resolvedPath);
  }

  validateProfile(profile: Pick<ModelProfile, 'ggufPath' | 'mmprojPath' | 'config'>): void {
    if (!isBasaltLaunchConfig(profile.config)) {
      throw new ValidationError('Basalt runtime requires a Basalt launch configuration.');
    }
    validateBasaltLaunchConfig(profile.config);
  }

  describeProfile(profile: ModelProfile): ProfilePreviewMetadata {
    const cfg = profile.config;
    return {
      contextWindow: cfg.contextWindow,
      maxTokens: cfg.maxTokens,
      reasoning: cfg.reasoning,
      supportsVision: isBasaltLaunchConfig(cfg) ? isBasaltVisionEnabled(cfg.vision) : false,
    };
  }

  async validateBuild(executablePath: string): Promise<BuildProbeResult> {
    const trimmed = executablePath.trim();
    if (!trimmed) {
      return { valid: false, error: 'Executable path is required.' };
    }
    const resolved = path.resolve(trimmed);
    try {
      const stat = await fs.stat(resolved);
      if (!stat.isFile()) {
        return { valid: false, error: `Path "${resolved}" is not a file.` };
      }
    } catch {
      return { valid: false, error: `Executable not found: ${resolved}` };
    }

    const installRoot = await resolveBasaltInstallRoot(resolved);
    if (!installRoot) {
      return {
        valid: false,
        error: 'Basalt serve/server.py not found next to or above executable.',
      };
    }

    try {
      const detectedVersion = this.probeVersionFn
        ? await this.probeVersionFn(resolved, installRoot)
        : await this.defaultProbeVersion(resolved, installRoot);
      return { valid: true, ...(detectedVersion ? { detectedVersion } : {}) };
    } catch (err) {
      return classifyBuildProbeError(err, resolved);
    }
  }

  async load(
    profile: ModelProfile,
    build: EngineBuild,
    hooks: RuntimeLoadHooks,
  ): Promise<RunningModelHandle> {
    if (!isBasaltLaunchConfig(profile.config)) {
      throw new ValidationError('Basalt runtime requires a Basalt launch configuration.');
    }
    const config = profile.config;
    validateBasaltLaunchConfig(config);

    const probe = await this.validateBuild(build.executablePath);
    if (!probe.valid) {
      throw new ValidationError(probe.error ?? 'Invalid Basalt executable.');
    }

    let configVisionEnabled = false;
    let configTargetAlias = config.alias?.trim();
    if (config.launchMode === 'config') {
      const cfgPath = path.resolve(config.configPath!.trim());
      let inspection: BasaltConfigInspection;
      try {
        inspection = await this.inspectConfig(cfgPath);
      } catch (err) {
        if (err instanceof NotFoundError) {
          throw new ValidationError(`Basalt config file not found: ${cfgPath}`);
        }
        throw err;
      }
      if (configTargetAlias) {
        const matched = inspection.models.find((m) => m.alias === configTargetAlias);
        if (!matched) {
          throw new ValidationError(
            `Alias "${configTargetAlias}" was not found in ${cfgPath}. Available: ${inspection.models
              .map((m) => m.alias)
              .join(', ')}`,
          );
        }
        configVisionEnabled = isBasaltVisionEnabled(matched.vision);
      } else {
        configTargetAlias = inspection.models[0]?.alias;
        configVisionEnabled = isBasaltVisionEnabled(inspection.models[0]?.vision);
      }
    } else {
      const modelPath = path.resolve(config.modelPath!.trim());
      try {
        await fs.access(modelPath);
      } catch {
        throw new ValidationError(`Basalt model file not found: ${modelPath}`);
      }
    }

    const port =
      config.portMode === 'fixed' && config.fixedPort
        ? config.fixedPort
        : await allocateLoopbackPort();

    const args = buildBasaltServerArgs(profile.id, config, port);
    const exePath = path.resolve(build.executablePath);
    const installRoot = (await resolveBasaltInstallRoot(exePath)) ?? path.dirname(exePath);
    const baseUrl = `http://127.0.0.1:${port}`;

    hooks.onLog({
      timestamp: new Date().toISOString(),
      stream: 'system',
      line: `Launching ${build.name}: ${path.basename(exePath)} ${args.join(' ')}`,
    });

    const child = this.spawnFn(exePath, args, {
      cwd: installRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
      },
    });

    let spawnError: Error | null = null;
    child.once('error', (err) => {
      spawnError = err;
      hooks.onLog({
        timestamp: new Date().toISOString(),
        stream: 'system',
        line: `basalt spawn error: ${err.message}`,
      });
    });

    if (!child.pid) {
      throw new ServiceUnavailableError(
        spawnError
          ? `Failed to spawn basalt process: ${(spawnError as Error).message}`
          : 'Failed to spawn basalt process.',
      );
    }
    const pid = child.pid;
    this.activeRootPids.add(pid);
    this.processes.set(pid, child);
    this.pidCache.set(pid, { pids: [pid], updatedAt: Date.now() });

    let exitInfo: { code: number | null; signal: string | null } | null = null;
    child.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      this.activeRootPids.delete(pid);
      this.processes.delete(pid);
      this.pidCache.delete(pid);
      hooks.onLog({
        timestamp: new Date().toISOString(),
        stream: 'system',
        line: `basalt (pid ${pid}) exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
      });
    });

    attachLineStream(child.stdout, 'stdout', hooks.onLog);
    attachLineStream(child.stderr, 'stderr', hooks.onLog);

    const startupDeadline = Date.now() + this.startupTimeoutMs;
    let lastLoggedPercent = -1;
    let lazyWakeTriggered = false;
    let readyHealth: BasaltHealthResponse | null = null;

    try {
      while (Date.now() < startupDeadline) {
        if (hooks.signal.aborted) {
          throw new ServiceUnavailableError('Model load was cancelled.');
        }
        if (spawnError !== null) {
          throw new ServiceUnavailableError(
            `basalt failed to start: ${(spawnError as Error).message}`,
          );
        }
        if (exitInfo !== null) {
          throw new ServiceUnavailableError(
            `basalt exited before becoming ready (code ${(exitInfo as { code: number | null }).code ?? 'unknown'}).`,
          );
        }

        const health = await this.fetchHealth(baseUrl);
        if (health) {
          if (health.body.loading && typeof health.body.percent === 'number') {
            const pct = Math.round(health.body.percent);
            if (lastLoggedPercent < 0 || pct - lastLoggedPercent >= 10 || pct === 100) {
              lastLoggedPercent = pct;
              hooks.onLog({
                timestamp: new Date().toISOString(),
                stream: 'system',
                line: `Basalt loading ${health.body.model ?? profile.name}: ${pct}%`,
              });
            }
          }

          if (health.ok && health.body.loaded === true) {
            readyHealth = health.body;
            break;
          }

          // Support lazy-loaded configs: trigger explicit model load once HTTP server is up.
          if (
            health.ok &&
            health.body.status === 'ok' &&
            health.body.loaded === false &&
            health.body.loading === false &&
            !lazyWakeTriggered
          ) {
            const wake = await this.triggerModelLoad(baseUrl, configTargetAlias);
            if (wake.ok) {
              lazyWakeTriggered = true;
            } else if (wake.status !== undefined) {
              throw new ServiceUnavailableError(
                `Basalt /v1/load rejected lazy wake (HTTP ${wake.status}): ${wake.error ?? 'unknown error'}`,
              );
            } else {
              hooks.onLog({
                timestamp: new Date().toISOString(),
                stream: 'system',
                line: `Basalt /v1/load attempt failed (${wake.error ?? 'network error'}); retrying on next poll.`,
              });
            }
          }
        }

        await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
      }

      if (!readyHealth) {
        throw new ServiceUnavailableError(
          `Timed out waiting for Basalt health endpoint at ${baseUrl}/health.`,
        );
      }

      // In config mode with an explicit alias that differs from the currently loaded model, swap to it.
      if (
        config.launchMode === 'config' &&
        configTargetAlias &&
        readyHealth.model !== configTargetAlias &&
        !(readyHealth.loaded_models ?? []).includes(configTargetAlias)
      ) {
        hooks.onLog({
          timestamp: new Date().toISOString(),
          stream: 'system',
          line: `Switching Basalt active model to "${configTargetAlias}"...`,
        });
        const swapRes = await this.triggerModelLoad(baseUrl, configTargetAlias);
        if (!swapRes.ok) {
          throw new ServiceUnavailableError(
            `Basalt failed to switch active model to "${configTargetAlias}": ${swapRes.error ?? `HTTP ${swapRes.status ?? 'unknown'}`}`,
          );
        }

        const swapDeadline = Date.now() + this.swapTimeoutMs;
        let swapped = false;
        while (Date.now() < swapDeadline) {
          if (hooks.signal.aborted) {
            throw new ServiceUnavailableError('Model load was cancelled.');
          }
          if (spawnError !== null) {
            throw new ServiceUnavailableError(
              `basalt failed while switching target model: ${(spawnError as Error).message}`,
            );
          }
          if (exitInfo !== null) {
            throw new ServiceUnavailableError('basalt exited while switching target model.');
          }
          const next = await this.fetchHealth(baseUrl);
          if (
            next?.ok &&
            next.body.loaded === true &&
            (next.body.model === configTargetAlias ||
              (next.body.loaded_models ?? []).includes(configTargetAlias))
          ) {
            readyHealth = next.body;
            swapped = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
        }

        if (!swapped) {
          throw new ServiceUnavailableError(
            `Timed out waiting for Basalt to switch active model to "${configTargetAlias}".`,
          );
        }
      }

      const modelsList = await this.fetchModelsList(baseUrl);
      const fallbackAlias =
        config.launchMode === 'model'
          ? config.alias?.trim() || profile.id
          : configTargetAlias || readyHealth.model || profile.id;

      const matchedRow =
        modelsList.find((m) => m.id === fallbackAlias) ??
        modelsList.find((m) => m.id === readyHealth?.model) ??
        modelsList[0];

      const apiModelId = matchedRow?.id || readyHealth.model || fallbackAlias;
      const contextWindow =
        matchedRow?.context_length ??
        matchedRow?.meta?.n_ctx ??
        readyHealth.max_context ??
        config.contextWindow;
      const supportsVision =
        typeof readyHealth.images === 'boolean'
          ? readyHealth.images
          : config.launchMode === 'config'
            ? configVisionEnabled
            : isBasaltVisionEnabled(config.vision);

      await this.refreshTrackedPids(pid);

      return {
        profileId: profile.id,
        profileName: profile.name,
        apiModelId,
        buildId: build.id,
        buildName: build.name,
        runtimeType: this.runtimeType,
        port,
        baseUrl,
        consoleUrl: baseUrl,
        pid,
        contextWindow,
        maxTokens: config.maxTokens,
        reasoning: config.reasoning,
        supportsVision,
        startedAt: new Date().toISOString(),
      };
    } catch (err) {
      await this.killTrackedTree(pid);
      this.activeRootPids.delete(pid);
      this.processes.delete(pid);
      this.pidCache.delete(pid);
      throw err;
    }
  }

  async unload(handle: RunningModelHandle): Promise<void> {
    this.activeRootPids.delete(handle.pid);
    await this.killTrackedTree(handle.pid);
    this.processes.delete(handle.pid);
    this.pidCache.delete(handle.pid);
  }

  async healthCheck(handle: RunningModelHandle): Promise<boolean> {
    if (!this.processTree.isAlive(handle.pid)) {
      return false;
    }
    const cached = this.pidCache.get(handle.pid);
    if ((!cached || Date.now() - cached.updatedAt > PID_CACHE_TTL_MS) && !this.pendingPidRefreshes.has(handle.pid)) {
      void this.refreshTrackedPids(handle.pid);
    }
    const health = await this.fetchHealth(handle.baseUrl);
    return Boolean(health?.ok && health.body.loaded === true);
  }

  getTrackedPids(handle: RunningModelHandle): number[] {
    const cached = this.pidCache.get(handle.pid);
    const rootAlive = this.processTree.isAlive(handle.pid);
    if (!rootAlive) {
      if (!cached) return [];
      return cached.pids.filter((p) => this.processTree.isAlive(p));
    }
    if (!cached) {
      if (handle.pid > 0 && !this.pendingPidRefreshes.has(handle.pid)) {
        void this.refreshTrackedPids(handle.pid);
      }
      return handle.pid > 0 ? [handle.pid] : [];
    }
    const stale = Date.now() - cached.updatedAt > PID_CACHE_TTL_MS;
    const anyDead = cached.pids.some((p) => !this.processTree.isAlive(p));
    if ((stale || anyDead) && !this.pendingPidRefreshes.has(handle.pid)) {
      void this.refreshTrackedPids(handle.pid);
    }
    return [...cached.pids];
  }

  private async defaultProbeVersion(exePath: string, cwd: string): Promise<string | undefined> {
    const { stdout, stderr } = await execFileAsync(exePath, ['--version'], {
      cwd,
      windowsHide: true,
      timeout: 8_000,
    });
    const text = `${stdout}\n${stderr}`.trim();
    return text.split(/\r?\n/).find((l) => l.trim())?.trim();
  }

  private async fetchHealth(
    baseUrl: string,
  ): Promise<{ ok: boolean; body: BasaltHealthResponse } | null> {
    try {
      const res = await this.fetchFn(`${baseUrl}/health`, {
        signal: AbortSignal.timeout(1_500),
      });
      const body = (await res.json().catch(() => ({}))) as BasaltHealthResponse;
      return { ok: res.ok, body };
    } catch {
      return null;
    }
  }

  private async fetchModelsList(
    baseUrl: string,
  ): Promise<NonNullable<BasaltModelsListResponse['data']>> {
    try {
      const res = await this.fetchFn(`${baseUrl}/v1/models`, {
        signal: AbortSignal.timeout(1_500),
      });
      if (!res.ok) return [];
      const payload = (await res.json()) as BasaltModelsListResponse;
      return Array.isArray(payload.data) ? payload.data : [];
    } catch {
      return [];
    }
  }

  private async triggerModelLoad(baseUrl: string, modelAlias?: string): Promise<TriggerLoadResult> {
    try {
      const res = await this.fetchFn(`${baseUrl}/v1/load`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(modelAlias ? { model: modelAlias } : {}),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        return { ok: true, status: res.status };
      }
      const text = (await res.text().catch(() => '')).trim().slice(0, 200);
      return { ok: false, status: res.status, error: text || `HTTP ${res.status}` };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private refreshTrackedPids(rootPid: number): Promise<number[]> {
    if (rootPid <= 0) return Promise.resolve([]);
    const inFlight = this.pendingPidRefreshes.get(rootPid);
    if (inFlight) {
      return inFlight;
    }

    const promise = (async () => {
      const existing = this.pidCache.get(rootPid);
      try {
        const pids = this.processTree.listTreePids
          ? await this.processTree.listTreePids(rootPid)
          : [rootPid];
        const normalized = pids.length > 0 ? Array.from(new Set(pids)) : [rootPid];
        if (this.activeRootPids.has(rootPid)) {
          this.pidCache.set(rootPid, { pids: normalized, updatedAt: Date.now() });
        }
        return normalized;
      } catch {
        const fallback = existing?.pids ?? [rootPid];
        if (this.activeRootPids.has(rootPid)) {
          this.pidCache.set(rootPid, { pids: fallback, updatedAt: Date.now() });
        }
        return fallback;
      } finally {
        this.pendingPidRefreshes.delete(rootPid);
      }
    })();

    this.pendingPidRefreshes.set(rootPid, promise);
    return promise;
  }

  private async killTrackedTree(rootPid: number): Promise<void> {
    const known = this.pidCache.get(rootPid)?.pids ?? [rootPid];
    await this.processTree.killTree(rootPid);
    const discovered =
      this.processTree.isAlive(rootPid) && this.processTree.listTreePids
        ? await this.processTree.listTreePids(rootPid).catch(() => known)
        : known;
    const allPids = Array.from(new Set([rootPid, ...known, ...discovered]));
    for (const pid of allPids) {
      if (pid !== rootPid && this.processTree.isAlive(pid)) {
        await this.processTree.killTree(pid);
      }
    }
  }
}
