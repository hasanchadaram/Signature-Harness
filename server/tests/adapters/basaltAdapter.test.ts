import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { EngineBuild, ModelLogEntry, ModelProfile } from '@signature-harness/contracts';
import { describe, expect, it, vi } from 'vitest';
import { BasaltRuntimeAdapter } from '../../src/adapters/runtimes/basaltAdapter.js';
import { MAX_CONFIG_FILE_BYTES } from '../../src/adapters/runtimes/runtimeUtils.js';
import { ServiceUnavailableError, ValidationError } from '../../src/core/errors.js';
import type { ProcessTreeController } from '../../src/core/ports/runtimePort.js';

function createFakeChild(pid: number) {
  const child = new EventEmitter() as EventEmitter & {
    pid: number;
    stdout: PassThrough;
    stderr: PassThrough;
  };
  child.pid = pid;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  return child;
}

describe('BasaltRuntimeAdapter', () => {
  it('validates basalt.exe + serve/server.py, waits past loading 503/200, resolves alias & tree PIDs, and kills tree on unload', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-basalt-test-'));
    try {
      const binDir = path.join(tmpDir, 'bin');
      const serveDir = path.join(tmpDir, 'serve');
      await fs.mkdir(binDir, { recursive: true });
      await fs.mkdir(serveDir, { recursive: true });

      const exePath = path.join(binDir, 'basalt.exe');
      const configPath = path.join(tmpDir, 'basalt_config.json');
      await fs.writeFile(exePath, 'stub-exe', 'utf8');
      await fs.writeFile(path.join(serveDir, 'server.py'), '# stub', 'utf8');
      await fs.writeFile(
        configPath,
        JSON.stringify({
          version: 2,
          models: [
            {
              model: './models/Qwen4.basalt',
              alias: 'qwen4',
              gpu: 0,
              kv: 'int8',
              'max-context': 128768,
              vision: 'dynamic',
            },
          ],
          server: { port: 8080 },
        }),
        'utf8',
      );

      let healthStep = 0;
      const alivePids = new Set([101, 202, 303]);
      const killedPids: number[] = [];

      const processTree: ProcessTreeController = {
        isAlive: (pid) => alivePids.has(pid),
        killTree: vi.fn(async (pid) => {
          killedPids.push(pid);
          if (pid === 101) {
            alivePids.delete(101);
            alivePids.delete(202);
            // Simulate child 303 still briefly alive to verify fallback cleanup
          } else {
            alivePids.delete(pid);
          }
        }),
        listTreePids: vi.fn(async (rootPid) => (rootPid === 101 ? [101, 202, 303] : [rootPid])),
      };

      const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) {
          healthStep += 1;
          if (healthStep === 1) {
            return new Response(
              JSON.stringify({
                status: 'loading',
                loaded: false,
                loading: true,
                percent: 45,
                model: 'qwen4',
              }),
              { status: 503, headers: { 'Content-Type': 'application/json' } },
            );
          }
          if (healthStep === 2) {
            // Also verify loaded:false with HTTP 200 does not resolve early!
            return new Response(
              JSON.stringify({
                status: 'loading',
                loaded: false,
                loading: true,
                percent: 90,
                model: 'qwen4',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              status: 'ok',
              loaded: true,
              loading: false,
              model: 'qwen4',
              max_context: 128768,
              images: true,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/v1/models')) {
          return new Response(
            JSON.stringify({
              object: 'list',
              data: [{ id: 'qwen4', context_length: 128768 }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      });

      const spawnedCalls: Array<{ cmd: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv }> = [];
      const spawnFn = vi.fn((cmd: string, args: readonly string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv }) => {
        spawnedCalls.push({
          cmd,
          args: [...args],
          cwd: opts.cwd ?? '',
          env: opts.env,
        });
        const child = createFakeChild(101);
        queueMicrotask(() => {
          child.stdout.write('[server] listening on 127.0.0.1\n');
        });
        return child as unknown as ReturnType<typeof import('node:child_process').spawn>;
      }) as unknown as typeof import('node:child_process').spawn;

      const adapter = new BasaltRuntimeAdapter(processTree, {
        startupTimeoutMs: 5_000,
        pollIntervalMs: 5,
        fetchFn: fetchFn as unknown as typeof fetch,
        spawnFn,
        probeVersionFn: async () => 'v0.7.3',
      });

      const probe = await adapter.validateBuild(exePath);
      expect(probe).toEqual({ valid: true, detectedVersion: 'v0.7.3' });

      const invalidProbe = await adapter.validateBuild(path.join(tmpDir, 'missing.exe'));
      expect(invalidProbe.valid).toBe(false);

      const build: EngineBuild = {
        id: 'b-basalt',
        name: 'basalt-v0.7.3',
        runtimeType: 'basalt',
        executablePath: exePath,
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };

      const profile: ModelProfile = {
        id: 'p-basalt',
        name: 'Qwen4 Config',
        buildId: build.id,
        ggufPath: configPath,
        config: {
          runtimeType: 'basalt',
          launchMode: 'config',
          configPath,
          alias: 'qwen4',
          contextWindow: 128768,
          maxTokens: 16384,
          reasoning: true,
          portMode: 'auto',
          extraArgs: [],
        },
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };

      const logs: ModelLogEntry[] = [];
      const handle = await adapter.load(profile, build, {
        signal: new AbortController().signal,
        onLog: (entry) => logs.push(entry),
      });

      expect(spawnedCalls).toHaveLength(1);
      expect(spawnedCalls[0].cwd).toBe(tmpDir);
      expect(spawnedCalls[0].env?.PYTHONUNBUFFERED).toBe('1');
      expect(spawnedCalls[0].args).toContain('--health-loading');
      expect(spawnedCalls[0].args).toContain('503');

      expect(handle.apiModelId).toBe('qwen4');
      expect(handle.consoleUrl).toBe(handle.baseUrl);
      expect(handle.contextWindow).toBe(128768);
      expect(handle.supportsVision).toBe(true);
      expect(adapter.getTrackedPids(handle)).toEqual([101, 202, 303]);
      expect(await adapter.healthCheck(handle)).toBe(true);
      expect(logs.some((l) => l.line.includes('45%'))).toBe(true);
      expect(logs.some((l) => l.line.includes('[server] listening'))).toBe(true);

      await adapter.unload(handle);
      expect(killedPids).toContain(101);
      expect(killedPids).toContain(303);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('uses an independent swapTimeoutMs and throws ServiceUnavailableError if alias swap times out', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-basalt-swap-'));
    try {
      const binDir = path.join(tmpDir, 'bin');
      const serveDir = path.join(tmpDir, 'serve');
      await fs.mkdir(binDir, { recursive: true });
      await fs.mkdir(serveDir, { recursive: true });
      const exePath = path.join(binDir, 'basalt.exe');
      const configPath = path.join(tmpDir, 'basalt_config.json');
      await fs.writeFile(exePath, 'stub', 'utf8');
      await fs.writeFile(path.join(serveDir, 'server.py'), '# stub', 'utf8');
      await fs.writeFile(
        configPath,
        JSON.stringify({
          version: 2,
          models: [
            { model: './a.basalt', alias: 'model-a' },
            { model: './b.basalt', alias: 'model-b' },
          ],
        }),
        'utf8',
      );

      const processTree: ProcessTreeController = {
        isAlive: () => true,
        killTree: vi.fn(async () => {}),
        listTreePids: vi.fn(async (p) => [p]),
      };

      const makeAdapter = (neverFinishSwap: boolean, swapTimeoutMs: number) => {
        let swapRequested = false;
        let startupPolls = 0;
        let swapPolls = 0;
        const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.endsWith('/v1/load')) {
            const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
            if (body.model === 'model-b') swapRequested = true;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (url.endsWith('/health')) {
            if (!swapRequested) {
              startupPolls += 1;
              if (startupPolls === 1) {
                // Consume >50% of startupTimeoutMs before startup completes
                await new Promise((r) => setTimeout(r, 85));
                return new Response(
                  JSON.stringify({ status: 'loading', loaded: false, loading: true }),
                  { status: 503 },
                );
              }
              return new Response(
                JSON.stringify({ status: 'ok', loaded: true, loading: false, model: 'model-a' }),
                { status: 200 },
              );
            }
            swapPolls += 1;
            if (!neverFinishSwap && swapPolls === 1) {
              // Consume >50% of swapTimeoutMs so total (startup + swap) exceeds startupTimeoutMs
              await new Promise((r) => setTimeout(r, 85));
              return new Response(
                JSON.stringify({ status: 'ok', loaded: true, loading: false, model: 'model-a' }),
                { status: 200 },
              );
            }
            if (!neverFinishSwap) {
              return new Response(
                JSON.stringify({ status: 'ok', loaded: true, loading: false, model: 'model-b' }),
                { status: 200 },
              );
            }
            return new Response(
              JSON.stringify({ status: 'ok', loaded: true, loading: false, model: 'model-a' }),
              { status: 200 },
            );
          }
          if (url.endsWith('/v1/models')) {
            return new Response(JSON.stringify({ data: [{ id: 'model-b' }] }), { status: 200 });
          }
          return new Response('{}', { status: 404 });
        });

        const spawnFn = vi.fn(() => {
          const child = createFakeChild(501);
          return child as unknown as ReturnType<typeof import('node:child_process').spawn>;
        }) as unknown as typeof import('node:child_process').spawn;

        return new BasaltRuntimeAdapter(processTree, {
          startupTimeoutMs: 150,
          swapTimeoutMs,
          pollIntervalMs: 5,
          fetchFn: fetchFn as unknown as typeof fetch,
          spawnFn,
          probeVersionFn: async () => 'v0.7.3',
        });
      };

      const build: EngineBuild = {
        id: 'b-1',
        name: 'basalt',
        runtimeType: 'basalt',
        executablePath: exePath,
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };
      const profile: ModelProfile = {
        id: 'p-1',
        name: 'Model B',
        buildId: 'b-1',
        ggufPath: configPath,
        config: {
          runtimeType: 'basalt',
          launchMode: 'config',
          configPath,
          alias: 'model-b',
          contextWindow: 32768,
          maxTokens: 4096,
          reasoning: false,
          portMode: 'auto',
          extraArgs: [],
        },
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };

      // Succeeds with independent swap deadline (~170ms total > 150ms startupTimeoutMs)
      const okAdapter = makeAdapter(false, 150);
      const handle = await okAdapter.load(profile, build, {
        signal: new AbortController().signal,
        onLog: () => {},
      });
      expect(handle.apiModelId).toBe('model-b');
      await okAdapter.unload(handle);

      // Throws ServiceUnavailableError instead of returning model-a when swap times out
      const timeoutAdapter = makeAdapter(true, 40);
      await expect(
        timeoutAdapter.load(profile, build, {
          signal: new AbortController().signal,
          onLog: () => {},
        }),
      ).rejects.toThrow(/switch active model/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('triggers lazy-load wake and fails fast when /v1/load returns HTTP 500', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-basalt-lazy-'));
    try {
      const binDir = path.join(tmpDir, 'bin');
      const serveDir = path.join(tmpDir, 'serve');
      await fs.mkdir(binDir, { recursive: true });
      await fs.mkdir(serveDir, { recursive: true });
      const exePath = path.join(binDir, 'basalt.exe');
      const modelPath = path.join(tmpDir, 'Qwen4.basalt');
      await fs.writeFile(exePath, 'stub', 'utf8');
      await fs.writeFile(path.join(serveDir, 'server.py'), '# stub', 'utf8');
      await fs.writeFile(modelPath, 'pack', 'utf8');

      const processTree: ProcessTreeController = {
        isAlive: () => true,
        killTree: vi.fn(async () => {}),
        listTreePids: vi.fn(async (p) => [p]),
      };

      const build: EngineBuild = {
        id: 'b-1',
        name: 'basalt',
        runtimeType: 'basalt',
        executablePath: exePath,
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };
      const profile: ModelProfile = {
        id: 'p-1',
        name: 'Model',
        buildId: 'b-1',
        ggufPath: modelPath,
        config: {
          runtimeType: 'basalt',
          launchMode: 'model',
          modelPath,
          alias: 'qwen4',
          contextWindow: 32768,
          maxTokens: 4096,
          reasoning: false,
          portMode: 'auto',
          extraArgs: [],
        },
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };

      let woke = false;
      const okFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/load')) {
          woke = true;
          return new Response('{}', { status: 200 });
        }
        if (url.endsWith('/health')) {
          return new Response(
            JSON.stringify({ status: 'ok', loaded: woke, loading: false, model: 'qwen4' }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: [{ id: 'qwen4' }] }), { status: 200 });
      });

      const okAdapter = new BasaltRuntimeAdapter(processTree, {
        startupTimeoutMs: 500,
        pollIntervalMs: 5,
        fetchFn: okFetch as unknown as typeof fetch,
        spawnFn: (() => createFakeChild(601)) as unknown as typeof import('node:child_process').spawn,
        probeVersionFn: async () => 'v0.7.3',
      });
      const handle = await okAdapter.load(profile, build, {
        signal: new AbortController().signal,
        onLog: () => {},
      });
      expect(woke).toBe(true);
      expect(handle.apiModelId).toBe('qwen4');
      await okAdapter.unload(handle);

      const failFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/load')) {
          return new Response('Out of memory', { status: 500 });
        }
        return new Response(JSON.stringify({ status: 'ok', loaded: false, loading: false }), {
          status: 200,
        });
      });

      const failAdapter = new BasaltRuntimeAdapter(processTree, {
        startupTimeoutMs: 5_000,
        pollIntervalMs: 5,
        fetchFn: failFetch as unknown as typeof fetch,
        spawnFn: (() => createFakeChild(602)) as unknown as typeof import('node:child_process').spawn,
        probeVersionFn: async () => 'v0.7.3',
      });
      await expect(
        failAdapter.load(profile, build, {
          signal: new AbortController().signal,
          onLog: () => {},
        }),
      ).rejects.toThrow(/HTTP 500/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates probe spawn errors vs non-zero exits, rejects >1MiB configs, coalesces pidCache, and handles spawn errors cleanly', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-basalt-edge-'));
    try {
      const binDir = path.join(tmpDir, 'bin');
      const serveDir = path.join(tmpDir, 'serve');
      await fs.mkdir(binDir, { recursive: true });
      await fs.mkdir(serveDir, { recursive: true });
      const exePath = path.join(binDir, 'basalt.exe');
      const bigCfg = path.join(tmpDir, 'basalt_big.json');
      const modelPath = path.join(tmpDir, 'Qwen4.basalt');
      await fs.writeFile(exePath, 'stub', 'utf8');
      await fs.writeFile(path.join(serveDir, 'server.py'), '# stub', 'utf8');
      await fs.writeFile(bigCfg, Buffer.alloc(MAX_CONFIG_FILE_BYTES + 10, 0x20));
      await fs.writeFile(modelPath, 'pack', 'utf8');

      // 1. validateBuild fails on EACCES, passes on numeric non-zero exit
      const eaccesAdapter = new BasaltRuntimeAdapter(
        { isAlive: () => false, killTree: async () => {} },
        {
          probeVersionFn: async () => {
            throw Object.assign(new Error('spawn EACCES'), { code: 'EACCES' });
          },
        },
      );
      expect((await eaccesAdapter.validateBuild(exePath)).valid).toBe(false);

      const exitCodeAdapter = new BasaltRuntimeAdapter(
        { isAlive: () => false, killTree: async () => {} },
        {
          probeVersionFn: async () => {
            throw Object.assign(new Error('exited 1'), { code: 1, stdout: '', stderr: '' });
          },
        },
      );
      expect((await exitCodeAdapter.validateBuild(exePath)).valid).toBe(true);

      // 2. inspectConfig rejects >1 MiB
      await expect(exitCodeAdapter.inspectConfig(bigCfg)).rejects.toThrow(ValidationError);

      // 3. pidCache coalescing, unload guard, and dead-root guard
      let rootAlive = true;
      let resolveTree!: (pids: number[]) => void;
      const listTreePids = vi.fn(
        () =>
          new Promise<number[]>((resolve) => {
            resolveTree = resolve;
          }),
      );
      const procTree: ProcessTreeController = {
        isAlive: (pid) => (pid === 701 ? rootAlive : false),
        killTree: vi.fn(async () => {
          rootAlive = false;
        }),
        listTreePids,
      };
      const cacheAdapter = new BasaltRuntimeAdapter(procTree, {
        startupTimeoutMs: 500,
        pollIntervalMs: 5,
        fetchFn: (async (input: RequestInfo | URL) => {
          if (String(input).endsWith('/health')) {
            return new Response(JSON.stringify({ status: 'ok', loaded: true, loading: false, model: 'q' }), {
              status: 200,
            });
          }
          return new Response(JSON.stringify({ data: [{ id: 'q' }] }), { status: 200 });
        }) as unknown as typeof fetch,
        spawnFn: (() => createFakeChild(701)) as unknown as typeof import('node:child_process').spawn,
        probeVersionFn: async () => 'v0.7.3',
      });

      const build: EngineBuild = {
        id: 'b-1',
        name: 'basalt',
        runtimeType: 'basalt',
        executablePath: exePath,
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };
      const profile: ModelProfile = {
        id: 'p-1',
        name: 'Model',
        buildId: 'b-1',
        ggufPath: modelPath,
        config: {
          runtimeType: 'basalt',
          launchMode: 'model',
          modelPath,
          contextWindow: 32768,
          maxTokens: 4096,
          reasoning: false,
          portMode: 'auto',
          extraArgs: [],
        },
        createdAt: '2026-12-14T00:00:00Z',
        updatedAt: '2026-12-14T00:00:00Z',
      };

      const loadPromise = cacheAdapter.load(profile, build, {
        signal: new AbortController().signal,
        onLog: () => {},
      });
      await vi.waitFor(() => expect(listTreePids).toHaveBeenCalledTimes(1));
      resolveTree([701, 702]);
      const handle = await loadPromise;

      // Dead child 702 triggers refresh; calling getTrackedPids repeatedly coalesces into 1 call
      const callsBefore = listTreePids.mock.calls.length;
      cacheAdapter.getTrackedPids(handle);
      cacheAdapter.getTrackedPids(handle);
      expect(listTreePids).toHaveBeenCalledTimes(callsBefore + 1);

      // Unload while refresh is in-flight prevents stale re-insertion and skips extra refresh when dead
      const unloadPromise = cacheAdapter.unload(handle);
      resolveTree([701, 702, 703]);
      await unloadPromise;
      await Promise.resolve();
      expect(cacheAdapter.getTrackedPids(handle)).toEqual([]);
      expect(listTreePids).toHaveBeenCalledTimes(callsBefore + 1);

      // 4. Async child 'error' event fails load cleanly without uncaught exception
      const errAdapter = new BasaltRuntimeAdapter(
        { isAlive: () => false, killTree: async () => {} },
        {
          startupTimeoutMs: 500,
          pollIntervalMs: 5,
          fetchFn: (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch,
          spawnFn: (() => {
            const child = createFakeChild(801);
            queueMicrotask(() => {
              child.emit('error', new Error('EACCES locked'));
            });
            return child as unknown as ReturnType<typeof import('node:child_process').spawn>;
          }) as unknown as typeof import('node:child_process').spawn,
          probeVersionFn: async () => 'v0.7.3',
        },
      );
      await expect(
        errAdapter.load(profile, build, {
          signal: new AbortController().signal,
          onLog: () => {},
        }),
      ).rejects.toThrow(/EACCES locked/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
