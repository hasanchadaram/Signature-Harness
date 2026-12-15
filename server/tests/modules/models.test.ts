import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EngineBuild, ModelProfile, ModelScanResult, WsServerEvent } from '@signature-harness/contracts';
import { describe, expect, it, vi } from 'vitest';
import { BasaltRuntimeAdapter } from '../../src/adapters/runtimes/basaltAdapter.js';
import { MAX_CONFIG_FILE_BYTES } from '../../src/adapters/runtimes/runtimeUtils.js';
import { createHarnessServer } from '../../src/bootstrap.js';
import type { BusyGuard } from '../../src/core/extensions/contracts.js';
import type {
  BasaltConfigInspectableAdapter,
  ModelDirectoryScannerPort,
  ModelRuntimeAdapter,
  ProcessTreeController,
  RunningModelHandle,
} from '../../src/core/ports/runtimePort.js';
import type { GpuTelemetryPort } from '../../src/core/ports/vramPort.js';
import type { WsSocketLike } from '../../src/adapters/transport/wsHub.js';

function createFakeDeps() {
  const handles: RunningModelHandle[] = [];
  let nextPid = 9000;
  let busyMessage: string | null = null;

  const adapter: ModelRuntimeAdapter = {
    runtimeType: 'llama-cpp',
    validateBuild: vi.fn(async (exePath: string) => ({
      valid: exePath.endsWith('.exe'),
      detectedVersion: 'llama-b12627',
      ...(exePath.endsWith('.exe') ? {} : { error: 'Must end with .exe' }),
    })),
    load: vi.fn(async (profile: ModelProfile, build: EngineBuild, hooks) => {
      nextPid += 1;
      hooks.onLog({
        timestamp: '2026-12-13T00:00:00Z',
        stream: 'stdout',
        line: `llama-server ready for ${profile.name}`,
      });
      const handle: RunningModelHandle = {
        profileId: profile.id,
        profileName: profile.name,
        buildId: build.id,
        buildName: build.name,
        runtimeType: 'llama-cpp',
        port: 18081,
        baseUrl: 'http://127.0.0.1:18081',
        pid: nextPid,
        contextWindow: profile.config.contextWindow,
        maxTokens: profile.config.maxTokens,
        reasoning: profile.config.reasoning,
        supportsVision: Boolean(profile.mmprojPath),
        startedAt: '2026-12-13T00:00:00Z',
      };
      handles.push(handle);
      return handle;
    }),
    unload: vi.fn(async () => {}),
    healthCheck: vi.fn(async () => true),
    getTrackedPids: (handle) => [handle.pid],
  };

  const scanner: ModelDirectoryScannerPort = {
    scanDirectory: vi.fn(async (directory): Promise<ModelScanResult> => ({
      directory,
      builds: [
        {
          name: 'b12627',
          runtimeType: 'llama-cpp',
          executablePath: `${directory}/llama-server.exe`,
          alreadyRegistered: false,
        },
      ],
      ggufs: [{ name: 'Qwen3', path: `${directory}/qwen.gguf`, kind: 'model', shardCount: 1, totalBytes: 1000 }],
      basaltArtifacts: [],
    })),
  };

  const processTree: ProcessTreeController = {
    isAlive: vi.fn(() => false),
    killTree: vi.fn(async () => {}),
  };

  const gpuTelemetry: GpuTelemetryPort = {
    readTelemetry: vi.fn(async () => ({
      device: {
        name: 'RTX 5070 Ti',
        totalMib: 16303,
        usedMib: 12000,
        reservedMib: 0,
        freeMib: 4303,
      },
      processes: [{ pid: 9001, usedMib: 11200 }],
    })),
  };

  const busyGuard: BusyGuard = {
    id: 'test-guard',
    busyReason: () => busyMessage,
  };

  return {
    adapter,
    scanner,
    processTree,
    gpuTelemetry,
    setBusy: (msg: string | null) => {
      busyMessage = msg;
    },
    busyGuard,
  };
}

describe('Models module', () => {
  it('supports build/profile CRUD, duplication, scan, load/unload lifecycle, and BusyGuard 409', async () => {
    const fake = createFakeDeps();
    const server = await createHarnessServer({
      config: { dbPath: ':memory:', port: 0, host: '127.0.0.1', allowedHosts: ['127.0.0.1', 'localhost'] },
      runtimeAdapters: [fake.adapter],
      scanner: fake.scanner,
      processTree: fake.processTree,
      gpuTelemetry: fake.gpuTelemetry,
      extraModules: [
        {
          id: 'test-busy',
          order: 99,
          registerRoutes(_routes, ctx) {
            ctx.registerBusyGuard(fake.busyGuard);
          },
        },
      ],
    });

    try {
      const buildRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/builds',
        payload: { name: 'b12627', executablePath: 'C:/AI/llama-server.exe' },
      });
      expect(buildRes.statusCode).toBe(201);
      const build = buildRes.json() as EngineBuild;

      const profRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/profiles',
        payload: {
          name: 'Qwen 64k',
          buildId: build.id,
          ggufPath: 'C:/AI/qwen.gguf',
          config: {
            contextWindow: 65536,
            maxTokens: 16384,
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
      });
      expect(profRes.statusCode).toBe(201);
      const profile = profRes.json() as ModelProfile;

      const dupRes = await server.app.inject({
        method: 'POST',
        url: `/api/v1/models/profiles/${profile.id}/duplicate`,
        payload: { name: 'Qwen 128k' },
      });
      expect(dupRes.statusCode).toBe(201);
      expect(dupRes.json().name).toBe('Qwen 128k');

      const scanRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/scan',
        payload: { directory: 'C:/AI' },
      });
      expect(scanRes.statusCode).toBe(200);
      expect(scanRes.json().ggufs).toHaveLength(1);

      const loadRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/load',
        payload: { profileId: profile.id },
      });
      expect(loadRes.statusCode).toBe(200);
      expect(loadRes.json().state).toBe('loaded');
      expect(loadRes.json().pid).toBe(9001);

      fake.setBusy('Pi turn is currently streaming.');
      const blockedUnload = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/unload',
      });
      expect(blockedUnload.statusCode).toBe(409);

      fake.setBusy(null);
      const unloadRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/unload',
      });
      expect(unloadRes.statusCode).toBe(200);
      expect(unloadRes.json().state).toBe('unloaded');
    } finally {
      await server.stop();
    }
  });

  it('delivers models.log only to clients subscribed via models.subscribe_logs', async () => {
    const fake = createFakeDeps();
    const server = await createHarnessServer({
      config: { dbPath: ':memory:', port: 0, host: '127.0.0.1', allowedHosts: ['127.0.0.1', 'localhost'] },
      runtimeAdapters: [fake.adapter],
      scanner: fake.scanner,
      processTree: fake.processTree,
      gpuTelemetry: fake.gpuTelemetry,
    });

    function createFakeSocket() {
      let onMessage: ((raw: Buffer | string) => void) | null = null;
      let onClose: (() => void) | null = null;
      const sent: WsServerEvent[] = [];
      const socket: WsSocketLike = {
        OPEN: 1,
        readyState: 1,
        send: (data: string) => sent.push(JSON.parse(data) as WsServerEvent),
        on(event: 'message' | 'close', listener: ((raw: Buffer | string) => void) | (() => void)) {
          if (event === 'message') onMessage = listener as (raw: Buffer | string) => void;
          if (event === 'close') onClose = listener as () => void;
        },
      };
      return {
        socket,
        sent,
        sendFromClient: (cmd: unknown) => onMessage?.(JSON.stringify(cmd)),
        closeFromClient: () => onClose?.(),
      };
    }

    try {
      const statusOnlyClient = createFakeSocket();
      const logClient = createFakeSocket();
      server.wsHub.attachClient(statusOnlyClient.socket);
      server.wsHub.attachClient(logClient.socket);

      statusOnlyClient.sendFromClient({ type: 'models.subscribe' });
      logClient.sendFromClient({ type: 'models.subscribe_logs' });

      expect(statusOnlyClient.sent.map((e) => e.type)).toEqual(['models.state']);
      expect(logClient.sent.map((e) => e.type)).toEqual([]);

      server.eventBus.emit('model.log', {
        entry: { timestamp: '2026-12-13T00:00:00Z', stream: 'stdout', line: 'slot ready' },
      });

      expect(statusOnlyClient.sent.some((e) => e.type === 'models.log')).toBe(false);
      expect(logClient.sent.filter((e) => e.type === 'models.log')).toHaveLength(1);

      logClient.sendFromClient({ type: 'models.unsubscribe_logs' });
      server.eventBus.emit('model.log', {
        entry: { timestamp: '2026-12-13T00:00:01Z', stream: 'stdout', line: 'after unsub' },
      });
      expect(logClient.sent.filter((e) => e.type === 'models.log')).toHaveLength(1);

      logClient.closeFromClient();
    } finally {
      await server.stop();
    }
  });

  it('supports Basalt build/profile CRUD, config inspection, and apiModelId/consoleUrl propagation', async () => {
    const fake = createFakeDeps();
    const realBasalt = new BasaltRuntimeAdapter(fake.processTree);
    const basaltAdapter: ModelRuntimeAdapter & BasaltConfigInspectableAdapter = {
      runtimeType: 'basalt',
      validateBuild: vi.fn(async () => ({ valid: true, detectedVersion: 'v0.7.3' })),
      validateProfile: (profile) => realBasalt.validateProfile(profile),
      resolvePrimaryPath: (explicitPath, config) => realBasalt.resolvePrimaryPath(explicitPath, config),
      inspectConfig: (configPath) => realBasalt.inspectConfig(configPath),
      load: vi.fn(async (profile, build): Promise<RunningModelHandle> => ({
        profileId: profile.id,
        profileName: profile.name,
        apiModelId: 'qwen4',
        buildId: build.id,
        buildName: build.name,
        runtimeType: 'basalt',
        port: 8080,
        baseUrl: 'http://127.0.0.1:8080',
        consoleUrl: 'http://127.0.0.1:8080',
        pid: 9100,
        contextWindow: profile.config.contextWindow,
        maxTokens: profile.config.maxTokens,
        reasoning: profile.config.reasoning,
        supportsVision: true,
        startedAt: '2026-12-14T00:00:00Z',
      })),
      unload: vi.fn(async () => {}),
      healthCheck: vi.fn(async () => true),
      getTrackedPids: (h) => [h.pid],
    };

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-models-basalt-'));
    const cfgPath = path.join(tmpDir, 'basalt_config.json');
    const oversizedCfgPath = path.join(tmpDir, 'basalt_oversized.json');
    await fs.writeFile(oversizedCfgPath, Buffer.alloc(MAX_CONFIG_FILE_BYTES + 1, 0x20));
    await fs.writeFile(
      cfgPath,
      JSON.stringify({
        version: 2,
        models: [
          {
            model: './Qwen4.basalt',
            alias: 'qwen4',
            gpu: 0,
            kv: 'int8',
            'max-context': 128768,
            vision: 'dynamic',
            'ram-reserve-mib': 1024,
          },
        ],
        server: { port: 8080 },
      }),
      'utf8',
    );

    const server = await createHarnessServer({
      config: { dbPath: ':memory:', port: 0, host: '127.0.0.1', allowedHosts: ['127.0.0.1', 'localhost'] },
      runtimeAdapters: [fake.adapter, basaltAdapter],
      scanner: fake.scanner,
      processTree: fake.processTree,
      gpuTelemetry: fake.gpuTelemetry,
    });

    try {
      const inspectRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/basalt/inspect-config',
        payload: { configPath: cfgPath },
      });
      expect(inspectRes.statusCode).toBe(200);
      expect(inspectRes.json().models[0]).toMatchObject({
        alias: 'qwen4',
        contextWindow: 128768,
        kv: 'int8',
        ramReserveMib: 1024,
      });

      const buildRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/builds',
        payload: {
          name: 'basalt-v0.7.3',
          runtimeType: 'basalt',
          executablePath: 'C:/AI/basalt/bin/basalt.exe',
        },
      });
      expect(buildRes.statusCode).toBe(201);
      const build = buildRes.json() as EngineBuild;

      const profRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/profiles',
        payload: {
          name: 'Qwen4 Basalt',
          buildId: build.id,
          config: {
            runtimeType: 'basalt',
            launchMode: 'config',
            configPath: cfgPath,
            alias: 'qwen4',
            contextWindow: 128768,
            maxTokens: 16384,
            reasoning: true,
            portMode: 'fixed',
            fixedPort: 8080,
            extraArgs: [],
          },
        },
      });
      expect(profRes.statusCode).toBe(201);
      const profile = profRes.json() as ModelProfile;

      const loadRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/load',
        payload: { profileId: profile.id },
      });
      expect(loadRes.statusCode).toBe(200);
      expect(loadRes.json()).toMatchObject({
        state: 'loaded',
        runtimeType: 'basalt',
        apiModelId: 'qwen4',
        consoleUrl: 'http://127.0.0.1:8080',
      });

      const emptyGgufRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/profiles',
        payload: {
          name: 'Invalid Llama',
          buildId: build.id,
          ggufPath: '',
          config: {
            contextWindow: 65536,
            maxTokens: 16384,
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
      });
      expect(emptyGgufRes.statusCode).toBe(422);

      const oversizedInspectRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/basalt/inspect-config',
        payload: { configPath: oversizedCfgPath },
      });
      expect(oversizedInspectRes.statusCode).toBe(422);

      const modelZeroRamRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/profiles',
        payload: {
          name: 'Qwen4 Zero Guard',
          buildId: build.id,
          config: {
            runtimeType: 'basalt',
            launchMode: 'model',
            modelPath: 'C:/AI/basalt/models/Qwen4.basalt',
            contextWindow: 128768,
            maxTokens: 16384,
            reasoning: true,
            ramReserveMib: 0,
            portMode: 'auto',
            extraArgs: [],
          },
        },
      });
      expect(modelZeroRamRes.statusCode).toBe(201);
      expect((modelZeroRamRes.json() as ModelProfile).config).toMatchObject({
        ramReserveMib: 0,
      });

      const invalidRamRes = await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/profiles',
        payload: {
          name: 'Qwen4 Negative Guard',
          buildId: build.id,
          config: {
            runtimeType: 'basalt',
            launchMode: 'model',
            modelPath: 'C:/AI/basalt/models/Qwen4.basalt',
            contextWindow: 128768,
            maxTokens: 16384,
            reasoning: true,
            ramReserveMib: -1,
            portMode: 'auto',
            extraArgs: [],
          },
        },
      });
      expect(invalidRamRes.statusCode).toBe(422);
    } finally {
      await server.stop();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
