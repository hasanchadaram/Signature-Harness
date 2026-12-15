import os from 'node:os';
import type {
  ChatStreamEvent,
  ContextUsage,
  PiRuntimeInfo,
  PiSlashCommand,
  PiThinkingLevel,
} from '@signature-harness/contracts';
import type { AgentSessionEvent } from '@signature-harness/engine';
import { describe, expect, it, vi } from 'vitest';
import { createHarnessServer } from '../../src/bootstrap.js';
import type { ModelRuntimeAdapter, RunningModelHandle } from '../../src/core/extensions/contracts.js';
import type {
  EngineAcquireOptions,
  EngineSessionEventListener,
  EngineSessionPoolPort,
  EngineSessionPort,
  EngineUiHandler,
} from '../../src/core/ports/engineSessionPort.js';
import type { EngineModelDescriptor } from '../../src/core/ports/inferenceSchedulerPort.js';
import type { ProcessTreeController } from '../../src/core/ports/runtimePort.js';
import type { GpuTelemetryPort } from '../../src/core/ports/vramPort.js';

class FakeEngineSession implements EngineSessionPort {
  readonly chatId: string;
  readonly cwd: string;
  readonly sessionFile: string;
  isAlive = true;

  readonly syncedModels: Array<{ model: EngineModelDescriptor; thinkingLevel: PiThinkingLevel }> =
    [];
  readonly promptedMessages: string[] = [];
  private readonly listeners = new Set<EngineSessionEventListener>();
  private uiHandler: EngineUiHandler | null = null;

  constructor(chatId: string, cwd: string) {
    this.chatId = chatId;
    this.cwd = cwd;
    this.sessionFile = `${os.tmpdir()}/fake-session-${chatId}.jsonl`;
  }

  subscribe(listener: EngineSessionEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setUiHandler(handler: EngineUiHandler | null): void {
    this.uiHandler = handler;
  }

  emit(event: AgentSessionEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async syncModel(model: EngineModelDescriptor, thinkingLevel: PiThinkingLevel): Promise<void> {
    this.syncedModels.push({ model, thinkingLevel });
  }

  async prompt(content: string): Promise<void> {
    this.promptedMessages.push(content);
    this.uiHandler?.onStatus('tok-speed', '55.0 tok/s');
    void this.uiHandler?.onUiPrompt({
      id: 'confirm-1',
      method: 'confirm',
      title: 'Proceed?',
      message: 'Apply edit',
    });

    const partial = {
      role: 'assistant' as const,
      content: [{ type: 'text' as const, text: 'Fixed the bug.' }],
      api: 'openai-completions' as const,
      provider: 'signature-local',
      model: this.syncedModels.at(-1)?.model.id ?? 'local',
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'stop' as const,
      timestamp: Date.now(),
    };

    this.emit({
      type: 'message_update',
      message: partial,
      assistantMessageEvent: {
        type: 'text_delta',
        contentIndex: 0,
        delta: 'Fixed the bug.',
        partial,
      },
    } as AgentSessionEvent);

    this.emit({
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'call-1',
        toolName: 'bash',
        content: [{ type: 'text', text: 'ok' }],
        isError: false,
        timestamp: Date.now(),
      },
    } as AgentSessionEvent);

    this.emit({
      type: 'message_end',
      message: {
        ...partial,
        usage: {
          input: 3880,
          output: 120,
          cacheRead: 8000,
          cacheWrite: 0,
          totalTokens: 12000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      },
    } as AgentSessionEvent);
  }

  async steer(_content: string): Promise<void> {}
  async followUp(_content: string): Promise<void> {}
  clearQueue(): { steering: string[]; followUp: string[] } {
    return { steering: [], followUp: [] };
  }
  async abort(): Promise<void> {}

  listCommands(): PiSlashCommand[] {
    return [{ name: 'review', description: 'Review diff', source: 'prompt' }];
  }

  getContextUsage(): ContextUsage {
    return { tokens: 12000, contextWindow: 65536, percent: 18.3 };
  }

  async dispose(): Promise<void> {
    this.isAlive = false;
  }
}

function createFakePool(sessions: Map<string, FakeEngineSession>): EngineSessionPoolPort {
  return {
    getRuntimeInfo: async (): Promise<PiRuntimeInfo> => ({
      available: true,
      version: '0.1.0',
      executable: 'in-process',
      agentDir: os.tmpdir(),
      sessionDir: os.tmpdir(),
      defaultWorkspace: os.tmpdir(),
    }),
    acquire: async ({ chatId, cwd }: EngineAcquireOptions) => {
      let existing = sessions.get(chatId);
      if (!existing || !existing.isAlive) {
        existing = new FakeEngineSession(chatId, cwd);
        sessions.set(chatId, existing);
      }
      return existing;
    },
    releaseChat: async (chatId) => {
      await sessions.get(chatId)?.dispose();
      sessions.delete(chatId);
    },
    reapIdle: async () => {},
    disposeAll: async () => {
      for (const s of sessions.values()) {
        await s.dispose();
      }
      sessions.clear();
    },
  };
}

describe('Chat module + In-process engine', () => {
  it('gates prompts on loaded model, syncs active model, streams events, and drops legacy bridge route', async () => {
    const sessions = new Map<string, FakeEngineSession>();
    const enginePool = createFakePool(sessions);

    const adapter: ModelRuntimeAdapter = {
      runtimeType: 'llama-cpp',
      validateBuild: async () => ({ valid: true }),
      load: async (profile, build): Promise<RunningModelHandle> => ({
        profileId: profile.id,
        profileName: profile.name,
        buildId: build.id,
        buildName: build.name,
        runtimeType: 'llama-cpp',
        port: 18083,
        baseUrl: 'http://127.0.0.1:18083',
        pid: 8888,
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

    const processTree: ProcessTreeController = { isAlive: () => false, killTree: async () => {} };
    const gpuTelemetry: GpuTelemetryPort = {
      readTelemetry: async () => ({ device: null, processes: [] }),
    };

    const server = await createHarnessServer({
      config: {
        dbPath: ':memory:',
        port: 0,
        host: '127.0.0.1',
        allowedHosts: ['127.0.0.1', 'localhost'],
        defaultWorkspace: os.tmpdir(),
      },
      runtimeAdapters: [adapter],
      processTree,
      gpuTelemetry,
      enginePool,
    });

    try {
      const engineStatus = await server.app.inject({ method: 'GET', url: '/api/v1/engine/status' });
      expect(engineStatus.statusCode).toBe(200);
      expect(engineStatus.json().version).toBe('0.1.0');
      expect(engineStatus.json().executable).toBe('in-process');

      const piStatusAlias = await server.app.inject({ method: 'GET', url: '/api/v1/pi/status' });
      expect(piStatusAlias.statusCode).toBe(200);
      expect(piStatusAlias.json().version).toBe('0.1.0');

      const legacyBridge = await server.app.inject({
        method: 'GET',
        url: '/api/v1/internal/pi-bridge/active-model',
      });
      expect(legacyBridge.statusCode).toBe(404);

      const chat = (
        await server.app.inject({ method: 'POST', url: '/api/v1/chats', payload: {} })
      ).json();

      // Prompt fails cleanly when no model is loaded
      const events: ChatStreamEvent[] = [];
      await expect(
        server.chatService.sendPrompt(chat.id, 'Fix bug', (e) => events.push(e)),
      ).rejects.toThrow(/No local model is loaded/i);

      // Load a local model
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
        })
      ).json();
      await server.app.inject({
        method: 'POST',
        url: '/api/v1/models/load',
        payload: { profileId: profile.id },
      });

      const cmdsRes = await server.app.inject({
        method: 'GET',
        url: `/api/v1/chats/${chat.id}/commands`,
      });
      expect(cmdsRes.json().map((c: { name: string }) => c.name)).toEqual(['review']);

      await server.chatService.sendPrompt(chat.id, 'Fix bug', (e) => events.push(e));
      const session = sessions.get(chat.id)!;
      expect(session.syncedModels).toHaveLength(1);
      expect(session.syncedModels[0].model).toMatchObject({
        provider: 'signature-local',
        id: profile.id,
        reasoning: true,
        contextWindow: 65536,
      });
      expect(session.promptedMessages).toEqual(['Fix bug']);
      expect(events.some((e) => e.type === 'status_updated' && e.key === 'tok-speed')).toBe(true);
      expect(events.some((e) => e.type === 'ui_prompt')).toBe(true);
      expect(events.some((e) => e.type === 'run_completed')).toBe(true);

      const contextEvents = events.filter((e) => e.type === 'context_updated');
      expect(contextEvents).toHaveLength(2);
      const finalContext = contextEvents[contextEvents.length - 1];
      expect(finalContext.type === 'context_updated' && finalContext.usage).toMatchObject({
        tokens: 12000,
        contextWindow: 65536,
        percent: 18.3,
      });
      expect(server.chatService.getContextUsage(chat.id)).toMatchObject({
        tokens: 12000,
        contextWindow: 65536,
      });

      const usageRes = await server.app.inject({
        method: 'GET',
        url: `/api/v1/chats/${chat.id}/context-usage`,
      });
      expect(usageRes.statusCode).toBe(200);
      expect(usageRes.json().usage).toMatchObject({ tokens: 12000, contextWindow: 65536 });

      const persisted = server.chatService.getChat(chat.id);
      expect(persisted.messages[1].content).toBe('Fixed the bug.');
    } finally {
      await server.stop();
    }
  });

  it('propagates distinct apiModelId (e.g. Basalt alias) into in-process engine syncModel', async () => {
    const sessions = new Map<string, FakeEngineSession>();
    const enginePool = createFakePool(sessions);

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
        consoleUrl: 'http://127.0.0.1:8080',
        pid: 8890,
        contextWindow: profile.config.contextWindow,
        maxTokens: profile.config.maxTokens,
        reasoning: profile.config.reasoning,
        supportsVision: true,
        startedAt: '2026-12-14T00:00:00Z',
      }),
      unload: vi.fn(async () => {}),
      healthCheck: async () => true,
      getTrackedPids: (h) => [h.pid],
    };

    const server = await createHarnessServer({
      config: {
        dbPath: ':memory:',
        port: 0,
        host: '127.0.0.1',
        allowedHosts: ['127.0.0.1', 'localhost'],
        defaultWorkspace: os.tmpdir(),
      },
      runtimeAdapters: [basaltAdapter],
      processTree: { isAlive: () => false, killTree: async () => {} },
      gpuTelemetry: { readTelemetry: async () => ({ device: null, processes: [] }) },
      enginePool,
    });

    try {
      const chat = (
        await server.app.inject({ method: 'POST', url: '/api/v1/chats', payload: {} })
      ).json();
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

      await server.chatService.sendPrompt(chat.id, 'Hello basalt', () => {});
      const session = sessions.get(chat.id)!;
      expect(session.syncedModels[0]?.model).toMatchObject({
        provider: 'signature-local',
        id: 'qwen4',
        input: ['text', 'image'],
      });
    } finally {
      await server.stop();
    }
  });

  it('reconciles leftover streaming assistant messages via reconcileInterruptedRuns', async () => {
    const server = await createHarnessServer({
      config: {
        dbPath: ':memory:',
        port: 0,
        host: '127.0.0.1',
        allowedHosts: ['127.0.0.1', 'localhost'],
        defaultWorkspace: os.tmpdir(),
      },
      processTree: { isAlive: () => false, killTree: async () => {} },
      gpuTelemetry: { readTelemetry: async () => ({ device: null, processes: [] }) },
      enginePool: createFakePool(new Map()),
    });

    try {
      const chat = (
        await server.app.inject({ method: 'POST', url: '/api/v1/chats', payload: {} })
      ).json();
      server.chatService['store'].appendMessage(chat.id, {
        id: 'msg-interrupted',
        role: 'assistant',
        content: 'partial',
        status: 'streaming',
        createdAt: new Date().toISOString(),
      });

      const reconciled = server.chatService.reconcileInterruptedRuns();
      expect(reconciled).toBe(1);
      const reloaded = server.chatService.getChat(chat.id);
      expect(reloaded.messages[0]).toMatchObject({
        id: 'msg-interrupted',
        status: 'failed',
        error: 'Interrupted by server restart.',
      });
    } finally {
      await server.stop();
    }
  });
});
