import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { EngineBuild, ModelLaunchConfig, ModelProfile } from '@signature-harness/contracts';
import { buildLlamaServerArgs, validateLaunchConfig } from '../../core/domain/llamaArgs.js';
import { ServiceUnavailableError, ValidationError } from '../../core/errors.js';
import type {
  BuildProbeResult,
  ModelRuntimeAdapter,
  ProfilePreviewMetadata,
  RunningModelHandle,
  RuntimeLoadHooks,
} from '../../core/extensions/contracts.js';
import type { ProcessTreeController } from '../../core/ports/runtimePort.js';
import {
  allocateLoopbackPort,
  attachLineStream,
  classifyBuildProbeError,
} from './runtimeUtils.js';

export { allocateLoopbackPort };

const execFileAsync = promisify(execFile);

export class LlamaCppRuntimeAdapter implements ModelRuntimeAdapter {
  readonly runtimeType = 'llama-cpp';
  private readonly processTree: ProcessTreeController;
  private readonly processes = new Map<number, ChildProcess>();
  private readonly startupTimeoutMs: number;

  constructor(processTree: ProcessTreeController, startupTimeoutMs = 120_000) {
    this.processTree = processTree;
    this.startupTimeoutMs = startupTimeoutMs;
  }

  resolvePrimaryPath(explicitPath: string | undefined, _config: ModelLaunchConfig): string {
    return explicitPath?.trim() ?? '';
  }

  validateProfile(profile: Pick<ModelProfile, 'ggufPath' | 'mmprojPath' | 'config'>): void {
    if (profile.config.runtimeType === 'basalt') {
      throw new ValidationError('llama-cpp runtime cannot validate a Basalt profile configuration.');
    }
    validateLaunchConfig(profile);
  }

  describeProfile(profile: ModelProfile): ProfilePreviewMetadata {
    return {
      contextWindow: profile.config.contextWindow,
      maxTokens: profile.config.maxTokens,
      reasoning: profile.config.reasoning,
      supportsVision: Boolean(profile.mmprojPath?.trim()),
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

    try {
      const { stdout, stderr } = await execFileAsync(resolved, ['--version'], {
        cwd: path.dirname(resolved),
        windowsHide: true,
        timeout: 8_000,
      });
      const text = `${stdout}\n${stderr}`.trim();
      const firstLine = text.split(/\r?\n/).find((l) => l.trim())?.trim();
      return { valid: true, ...(firstLine ? { detectedVersion: firstLine } : {}) };
    } catch (err) {
      return classifyBuildProbeError(err, resolved);
    }
  }

  async load(
    profile: ModelProfile,
    build: EngineBuild,
    hooks: RuntimeLoadHooks,
  ): Promise<RunningModelHandle> {
    this.validateProfile(profile);
    const probe = await this.validateBuild(build.executablePath);
    if (!probe.valid) {
      throw new ValidationError(probe.error ?? 'Invalid llama.cpp executable.');
    }

    try {
      await fs.access(profile.ggufPath);
    } catch {
      throw new ValidationError(`GGUF file not found: ${profile.ggufPath}`);
    }

    if (profile.mmprojPath) {
      try {
        await fs.access(profile.mmprojPath);
      } catch {
        throw new ValidationError(`mmproj file not found: ${profile.mmprojPath}`);
      }
    }

    const port =
      profile.config.portMode === 'fixed' && profile.config.fixedPort
        ? profile.config.fixedPort
        : await allocateLoopbackPort();

    const args = buildLlamaServerArgs(profile, port);
    const exePath = path.resolve(build.executablePath);
    const baseUrl = `http://127.0.0.1:${port}`;

    hooks.onLog({
      timestamp: new Date().toISOString(),
      stream: 'system',
      line: `Launching ${build.name}: ${path.basename(exePath)} ${args.join(' ')}`,
    });

    const child = spawn(exePath, args, {
      cwd: path.dirname(exePath),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let spawnError: Error | null = null;
    child.once('error', (err) => {
      spawnError = err;
      hooks.onLog({
        timestamp: new Date().toISOString(),
        stream: 'system',
        line: `llama-server spawn error: ${err.message}`,
      });
    });

    if (!child.pid) {
      throw new ServiceUnavailableError(
        spawnError
          ? `Failed to spawn llama-server process: ${(spawnError as Error).message}`
          : 'Failed to spawn llama-server process.',
      );
    }
    const pid = child.pid;
    this.processes.set(pid, child);

    let exitInfo: { code: number | null; signal: string | null } | null = null;
    child.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      this.processes.delete(pid);
      hooks.onLog({
        timestamp: new Date().toISOString(),
        stream: 'system',
        line: `llama-server (pid ${pid}) exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
      });
    });

    attachLineStream(child.stdout, 'stdout', hooks.onLog);
    attachLineStream(child.stderr, 'stderr', hooks.onLog);

    const deadline = Date.now() + this.startupTimeoutMs;
    try {
      while (Date.now() < deadline) {
        if (hooks.signal.aborted) {
          throw new ServiceUnavailableError('Model load was cancelled.');
        }
        if (spawnError !== null) {
          throw new ServiceUnavailableError(
            `llama-server failed to start: ${(spawnError as Error).message}`,
          );
        }
        if (exitInfo !== null) {
          throw new ServiceUnavailableError(
            `llama-server exited before becoming ready (code ${(exitInfo as { code: number | null }).code ?? 'unknown'}).`,
          );
        }
        if (await this.probeHealthUrl(baseUrl)) {
          return {
            profileId: profile.id,
            profileName: profile.name,
            apiModelId: profile.id,
            buildId: build.id,
            buildName: build.name,
            runtimeType: this.runtimeType,
            port,
            baseUrl,
            pid,
            contextWindow: profile.config.contextWindow,
            maxTokens: profile.config.maxTokens,
            reasoning: profile.config.reasoning,
            supportsVision: Boolean(profile.mmprojPath?.trim()),
            startedAt: new Date().toISOString(),
          };
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new ServiceUnavailableError(
        `Timed out waiting for llama-server health endpoint at ${baseUrl}/health.`,
      );
    } catch (err) {
      await this.processTree.killTree(pid);
      this.processes.delete(pid);
      throw err;
    }
  }

  async unload(handle: RunningModelHandle): Promise<void> {
    await this.processTree.killTree(handle.pid);
    this.processes.delete(handle.pid);
  }

  async healthCheck(handle: RunningModelHandle): Promise<boolean> {
    if (!this.processTree.isAlive(handle.pid)) {
      return false;
    }
    return this.probeHealthUrl(handle.baseUrl);
  }

  getTrackedPids(handle: RunningModelHandle): number[] {
    return handle.pid > 0 ? [handle.pid] : [];
  }

  private async probeHealthUrl(baseUrl: string): Promise<boolean> {
    try {
      const res = await fetch(`${baseUrl}/health`, {
        signal: AbortSignal.timeout(1_500),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
