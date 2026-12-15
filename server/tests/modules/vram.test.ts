import { describe, expect, it, vi } from 'vitest';
import { createHarnessServer } from '../../src/bootstrap.js';
import type { ModelRuntimeAdapter, RunningModelHandle } from '../../src/core/extensions/contracts.js';
import type { ProcessTreeController } from '../../src/core/ports/runtimePort.js';
import type { GpuTelemetryPort } from '../../src/core/ports/vramPort.js';

describe('VRAM module', () => {
  it('attributes active llama-server PID VRAM, splits Harness vs System/Driver, and enforces BusyGuard on unload', async () => {
    let busy: string | null = null;
    const adapter: ModelRuntimeAdapter = {
      runtimeType: 'llama-cpp',
      validateBuild: async () => ({ valid: true }),
      load: async (profile, build): Promise<RunningModelHandle> => ({
        profileId: profile.id,
        profileName: profile.name,
        buildId: build.id,
        buildName: build.name,
        runtimeType: 'llama-cpp',
        port: 18082,
        baseUrl: 'http://127.0.0.1:18082',
        pid: 7777,
        contextWindow: profile.config.contextWindow,
        maxTokens: profile.config.maxTokens,
        reasoning: true,
        supportsVision: false,
        startedAt: '2026-12-13T00:00:00Z',
      }),
      unload: vi.fn(async () => {}),
      healthCheck: async () => true,
      getTrackedPids: (h) => [h.pid],
    };

    const readTelemetry = vi.fn(async () => ({
      device: {
        name: 'RTX 5070 Ti',
        totalMib: 16303,
        usedMib: 11192,
        reservedMib: 308,
        freeMib: 4803,
      },
      processes: [{ pid: 7777, usedMib: 10240 }],
    }));

    const gpuTelemetry: GpuTelemetryPort = { readTelemetry };

    const processTree: ProcessTreeController = {
      isAlive: () => false,
      killTree: async () => {},
    };

    const server = await createHarnessServer({
      config: { dbPath: ':memory:', port: 0, host: '127.0.0.1', allowedHosts: ['127.0.0.1', 'localhost'] },
      runtimeAdapters: [adapter],
      processTree,
      gpuTelemetry,
      extraModules: [
        {
          id: 'busy-guard',
          order: 99,
          registerRoutes(_routes, ctx) {
            ctx.registerBusyGuard({ id: 'test', busyReason: () => busy });
          },
        },
      ],
    });

    try {
      const build = (
        await server.app.inject({
          method: 'POST',
          url: '/api/v1/builds',
          payload: { name: 'cuda', executablePath: 'C:/AI/llama-server.exe' },
        })
      ).json();

      const profile = (
        await server.app.inject({
          method: 'POST',
          url: '/api/v1/models/profiles',
          payload: {
            name: 'Qwen 27B',
            buildId: build.id,
            ggufPath: 'C:/AI/qwen.gguf',
            config: {
              contextWindow: 32768,
              maxTokens: 8192,
              reasoning: true,
              gpuLayers: -1,
              flashAttn: true,
              cacheTypeK: 'q8_0',
              cacheTypeV: 'q8_0',
              parallelSlots: 1,
              portMode: 'auto',
              extraArgs: [],
            },
          },
        })
      ).json();

      await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/load',
        payload: { profileId: profile.id },
      });

      readTelemetry.mockClear();
      const vramRes = await server.app.inject({ method: 'GET', url: '/api/v1/vram' });
      expect(vramRes.statusCode).toBe(200);
      expect(readTelemetry).toHaveBeenCalledTimes(1);

      const snap = vramRes.json();
      expect(snap.device).toMatchObject({
        usedMib: 10240,
        reservedMib: 1260,
        freeMib: 4803,
        totalMib: 16303,
      });
      expect(snap.models[0]).toMatchObject({
        id: profile.id,
        modelName: 'Qwen 27B',
        vramMib: 10240,
        state: 'idle',
        canUnload: true,
      });

      busy = 'Streaming response';
      const blocked = await server.app.inject({
        method: 'POST',
        url: '/api/v1/vram/unload',
        payload: { modelId: profile.id },
      });
      expect(blocked.statusCode).toBe(409);

      busy = null;
      const unloaded = await server.app.inject({
        method: 'POST',
        url: '/api/v1/vram/unload',
        payload: { modelId: profile.id },
      });
      expect(unloaded.statusCode).toBe(200);
      expect(unloaded.json().models).toEqual([]);
    } finally {
      await server.stop();
    }
  });

  it('sums VRAM across multiple descendant PIDs (e.g. Basalt launcher + Python + engine)', async () => {
    const basaltAdapter: ModelRuntimeAdapter = {
      runtimeType: 'basalt',
      validateBuild: async () => ({ valid: true }),
      load: async (profile, build): Promise<RunningModelHandle> => ({
        profileId: profile.id,
        profileName: profile.name,
        apiModelId: 'qwen4',
        buildId: build.id,
        buildName: build.name,
        runtimeType: 'basalt',
        port: 8080,
        baseUrl: 'http://127.0.0.1:8080',
        pid: 1001,
        contextWindow: profile.config.contextWindow,
        maxTokens: profile.config.maxTokens,
        reasoning: true,
        supportsVision: true,
        startedAt: '2026-12-14T00:00:00Z',
      }),
      unload: vi.fn(async () => {}),
      healthCheck: async () => true,
      getTrackedPids: () => [1001, 1002, 1003, 1004],
    };

    const server = await createHarnessServer({
      config: { dbPath: ':memory:', port: 0, host: '127.0.0.1', allowedHosts: ['127.0.0.1', 'localhost'] },
      runtimeAdapters: [basaltAdapter],
      processTree: { isAlive: () => true, killTree: async () => {} },
      gpuTelemetry: {
        readTelemetry: async () => ({
          device: {
            name: 'RTX 5070 Ti',
            totalMib: 16303,
            usedMib: 14000,
            reservedMib: 300,
            freeMib: 2303,
          },
          processes: [
            { pid: 1003, usedMib: 12200 },
            { pid: 1004, usedMib: 600 },
          ],
        }),
      },
    });

    try {
      const build = (
        await server.app.inject({
          method: 'POST',
          url: '/api/v1/builds',
          payload: {
            name: 'basalt',
            runtimeType: 'basalt',
            executablePath: 'C:/AI/basalt/bin/basalt.exe',
          },
        })
      ).json();

      const profile = (
        await server.app.inject({
          method: 'POST',
          url: '/api/v1/models/profiles',
          payload: {
            name: 'Qwen4 Basalt',
            buildId: build.id,
            config: {
              runtimeType: 'basalt',
              launchMode: 'model',
              modelPath: 'C:/AI/Qwen4.basalt',
              alias: 'qwen4',
              contextWindow: 128768,
              maxTokens: 16384,
              reasoning: true,
              portMode: 'auto',
              extraArgs: [],
            },
          },
        })
      ).json();

      await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/load',
        payload: { profileId: profile.id },
      });

      const vramRes = await server.app.inject({ method: 'GET', url: '/api/v1/vram' });
      expect(vramRes.statusCode).toBe(200);
      expect(vramRes.json().models[0]).toMatchObject({
        id: profile.id,
        vramMib: 12800,
        backend: 'basalt (basalt)',
      });
    } finally {
      await server.stop();
    }
  });
});
