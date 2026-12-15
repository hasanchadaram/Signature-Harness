import fs from 'node:fs';
import path from 'node:path';
import type { PiRuntimeInfo } from '@signature-harness/contracts';
import { InMemoryCredentialStore, InMemoryModelsStore } from '@signature-harness/ai';
import {
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  VERSION as ENGINE_VERSION,
} from '@signature-harness/engine';
import type { ServerConfig } from '../../core/extensions/contracts.js';
import type {
  EngineAcquireOptions,
  EngineSessionPoolPort,
  EngineSessionPort,
} from '../../core/ports/engineSessionPort.js';
import {
  InProcessEngineSession,
  type EngineStreamSimpleFn,
} from './inProcessEngineSession.js';

interface PoolEntry {
  session: EngineSessionPort;
  lastUsedAt: number;
}

export class InProcessEnginePool implements EngineSessionPoolPort {
  private readonly config: ServerConfig;
  private readonly getExtraExtensions: () => string[];
  private readonly maxSessions: number;
  private readonly idleTtlMs: number;
  private readonly clock: () => number;
  private readonly isChatBusy: (chatId: string) => boolean;
  private readonly streamSimpleOverride?: EngineStreamSimpleFn;
  private readonly includeBuiltinExtensions: boolean;
  private readonly entries = new Map<string, PoolEntry>();

  constructor(deps: {
    config: ServerConfig;
    getExtraExtensions?: () => string[];
    maxSessions?: number;
    idleTtlMs?: number;
    clock?: () => number;
    isChatBusy?: (chatId: string) => boolean;
    streamSimple?: EngineStreamSimpleFn;
    includeBuiltinExtensions?: boolean;
  }) {
    this.config = deps.config;
    this.getExtraExtensions = deps.getExtraExtensions ?? (() => []);
    this.maxSessions = deps.maxSessions ?? 4;
    this.idleTtlMs = deps.idleTtlMs ?? 600_000;
    this.clock = deps.clock ?? (() => Date.now());
    this.isChatBusy = deps.isChatBusy ?? (() => false);
    this.streamSimpleOverride = deps.streamSimple;
    this.includeBuiltinExtensions = deps.includeBuiltinExtensions ?? true;
  }

  async getRuntimeInfo(): Promise<PiRuntimeInfo> {
    return {
      available: true,
      version: ENGINE_VERSION || '0.1.0',
      executable: 'in-process',
      agentDir: this.config.agentDir,
      sessionDir: this.config.sessionDir,
      defaultWorkspace: this.config.defaultWorkspace,
    };
  }

  async acquire(options: EngineAcquireOptions): Promise<EngineSessionPort> {
    await this.reapIdle();

    const resolvedCwd = path.resolve(options.cwd || this.config.defaultWorkspace);
    const existing = this.entries.get(options.chatId);
    if (existing) {
      if (existing.session.isAlive && path.resolve(existing.session.cwd) === resolvedCwd) {
        existing.lastUsedAt = this.clock();
        return existing.session;
      }
      this.entries.delete(options.chatId);
      await existing.session.dispose();
    }

    await this.evictLruIfNeeded();

    fs.mkdirSync(this.config.sessionDir, { recursive: true });
    fs.mkdirSync(this.config.agentDir, { recursive: true });

    const settingsManager = SettingsManager.create(resolvedCwd, this.config.agentDir);
    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsPath: null,
      modelsStore: new InMemoryModelsStore(),
      allowModelNetwork: false,
      refreshOnCreate: false,
    });

    const extensionFactories = this.includeBuiltinExtensions
      ? [
          createCodemodeExtension(),
          createToolSearchExtension(),
          createMcpExtension(),
        ]
      : [];

    const resourceLoader = new DefaultResourceLoader({
      cwd: resolvedCwd,
      agentDir: this.config.agentDir,
      settingsManager,
      additionalExtensionPaths: this.getExtraExtensions(),
      extensionFactories,
    });
    await resourceLoader.reload();

    const sessionManager =
      options.sessionFile && fs.existsSync(options.sessionFile)
        ? SessionManager.open(options.sessionFile, this.config.sessionDir, resolvedCwd)
        : SessionManager.create(resolvedCwd, this.config.sessionDir);

    const { session } = await createAgentSession({
      cwd: resolvedCwd,
      agentDir: this.config.agentDir,
      modelRuntime,
      settingsManager,
      resourceLoader,
      sessionManager,
    });

    const wrapped = await InProcessEngineSession.create({
      chatId: options.chatId,
      cwd: resolvedCwd,
      session,
      modelRuntime,
      streamSimple: this.streamSimpleOverride,
    });

    this.entries.set(options.chatId, {
      session: wrapped,
      lastUsedAt: this.clock(),
    });
    return wrapped;
  }

  async releaseChat(chatId: string): Promise<void> {
    const entry = this.entries.get(chatId);
    if (!entry) return;
    this.entries.delete(chatId);
    await entry.session.dispose();
  }

  async reapIdle(): Promise<void> {
    const now = this.clock();
    const toClose: EngineSessionPort[] = [];

    for (const [chatId, entry] of this.entries.entries()) {
      if (!entry.session.isAlive) {
        this.entries.delete(chatId);
        continue;
      }
      if (!this.isChatBusy(chatId) && now - entry.lastUsedAt > this.idleTtlMs) {
        this.entries.delete(chatId);
        toClose.push(entry.session);
      }
    }

    await Promise.all(toClose.map((s) => s.dispose()));
  }

  async disposeAll(): Promise<void> {
    const all = Array.from(this.entries.values(), (e) => e.session);
    this.entries.clear();
    await Promise.all(all.map((s) => s.dispose()));
  }

  private async evictLruIfNeeded(): Promise<void> {
    while (this.entries.size >= this.maxSessions) {
      let oldestChatId: string | null = null;
      let oldestTime = Number.POSITIVE_INFINITY;

      for (const [chatId, entry] of this.entries.entries()) {
        if (this.isChatBusy(chatId)) continue;
        if (entry.lastUsedAt < oldestTime) {
          oldestTime = entry.lastUsedAt;
          oldestChatId = chatId;
        }
      }

      if (!oldestChatId) break;
      const victim = this.entries.get(oldestChatId)!;
      this.entries.delete(oldestChatId);
      await victim.session.dispose();
    }
  }
}
