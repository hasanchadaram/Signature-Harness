import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ChatConfigUpdate,
  ChatMessage,
  ChatStreamEvent,
  ChatSummary,
  ChatThread,
  ContextUsage,
  PiRuntimeInfo,
  PiSlashCommand,
  PiThinkingLevel,
  PiUiPromptResponse,
} from '@signature-harness/contracts';
import { buildContextUsage } from '../../core/domain/contextUsage.js';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors.js';
import type { ServerConfig } from '../../core/extensions/contracts.js';
import type { ChatStorePort } from '../../core/ports/chatStorePort.js';
import type {
  EngineSessionPoolPort,
  EngineSessionPort,
} from '../../core/ports/engineSessionPort.js';
import type { InferenceSchedulerPort } from '../../core/ports/inferenceSchedulerPort.js';
import type { RunManagerPort } from '../../core/ports/runManagerPort.js';

export class ChatService {
  private readonly config: ServerConfig;
  private readonly store: ChatStorePort;
  private readonly enginePool: EngineSessionPoolPort;
  private readonly inferenceScheduler: InferenceSchedulerPort;
  private readonly runManager: RunManagerPort;
  private readonly contextUsageByChat = new Map<string, ContextUsage>();
  private readonly activeSessionsByChat = new Map<string, EngineSessionPort>();

  constructor(deps: {
    config: ServerConfig;
    store: ChatStorePort;
    enginePool: EngineSessionPoolPort;
    inferenceScheduler: InferenceSchedulerPort;
    runManager: RunManagerPort;
  }) {
    this.config = deps.config;
    this.store = deps.store;
    this.enginePool = deps.enginePool;
    this.inferenceScheduler = deps.inferenceScheduler;
    this.runManager = deps.runManager;
  }

  reconcileInterruptedRuns(): number {
    return this.store.reconcileInterruptedRuns?.('Interrupted by server restart.') ?? 0;
  }

  isChatBusy(chatId: string): boolean {
    return this.runManager.isChatBusy(chatId);
  }

  getEngineStatus(): Promise<PiRuntimeInfo> {
    return this.enginePool.getRuntimeInfo();
  }

  listChats(): ChatSummary[] {
    return this.store.listChats();
  }

  /** Last known context fill for a chat, or null when no turn has run in this process yet. */
  getContextUsage(chatId: string): ContextUsage | null {
    this.getChat(chatId);
    const cached = this.contextUsageByChat.get(chatId) ?? null;
    if (!cached) return null;
    const activeContextWindow = this.inferenceScheduler.getActiveContextWindow();
    if (activeContextWindow && activeContextWindow !== cached.contextWindow) {
      return buildContextUsage(cached.tokens, activeContextWindow);
    }
    return cached;
  }

  getChat(id: string): ChatThread {
    const chat = this.store.getChat(id);
    if (!chat) throw new NotFoundError(`Chat "${id}" not found.`);
    return chat;
  }

  async createChat(input?: {
    title?: string;
    workspacePath?: string;
    thinkingLevel?: PiThinkingLevel;
  }): Promise<ChatThread> {
    const workspace = await this.validateWorkspace(
      input?.workspacePath?.trim() || this.config.defaultWorkspace,
    );
    return this.store.createChat({
      id: crypto.randomUUID(),
      title: input?.title?.trim() || 'New Chat',
      workspacePath: workspace,
      thinkingLevel: input?.thinkingLevel ?? 'low',
    });
  }

  async updateChat(id: string, patch: ChatConfigUpdate): Promise<ChatThread> {
    const existing = this.getChat(id);
    if (this.runManager.isChatBusy(id) && patch.workspacePath !== undefined) {
      throw new ConflictError('Cannot change workspace folder while a turn is running.');
    }

    let resolvedWorkspace: string | undefined;
    if (patch.workspacePath !== undefined) {
      resolvedWorkspace = await this.validateWorkspace(patch.workspacePath);
    }

    const updated = this.store.updateChat(id, {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(resolvedWorkspace !== undefined ? { workspacePath: resolvedWorkspace } : {}),
      ...(patch.thinkingLevel !== undefined ? { thinkingLevel: patch.thinkingLevel } : {}),
    });

    if (
      resolvedWorkspace !== undefined &&
      path.resolve(resolvedWorkspace) !== path.resolve(existing.workspacePath)
    ) {
      await this.enginePool.releaseChat(id);
    }

    return updated;
  }

  async deleteChat(id: string): Promise<void> {
    const existing = this.getChat(id);
    await this.runManager.cancelChatRun(id);
    await this.enginePool.releaseChat(id);
    this.contextUsageByChat.delete(id);

    if (existing.piSessionFile) {
      const resolvedSession = path.resolve(existing.piSessionFile);
      const resolvedDir = path.resolve(this.config.sessionDir);
      if (resolvedSession.startsWith(resolvedDir + path.sep)) {
        await fs.unlink(resolvedSession).catch(() => {});
      }
    }

    if (!this.store.deleteChat(id)) {
      throw new NotFoundError(`Chat "${id}" not found.`);
    }
  }

  async listSlashCommands(chatId: string): Promise<PiSlashCommand[]> {
    const chat = this.getChat(chatId);
    const session = await this.enginePool.acquire({
      chatId: chat.id,
      cwd: chat.workspacePath,
      sessionFile: chat.piSessionFile,
    });
    return session.listCommands();
  }

  async sendPrompt(
    chatId: string,
    rawContent: string,
    emit: (event: ChatStreamEvent) => void,
  ): Promise<void> {
    const content = rawContent.trim();
    if (!content) {
      throw new ValidationError('Prompt content cannot be empty.');
    }

    const chat = this.getChat(chatId);
    if (this.runManager.isChatBusy(chatId)) {
      throw new ConflictError('A turn is already streaming in this chat. Use Steer or Follow-up.');
    }

    const activeModel = this.inferenceScheduler.resolveActiveModel();
    const releaseSlot = await this.inferenceScheduler.acquireInferenceSlot();

    const now = new Date().toISOString();
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content,
      createdAt: now,
    };
    const assistantMessageId = crypto.randomUUID();
    const assistantMessage: ChatMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      steps: [],
      blocks: [],
      createdAt: new Date().toISOString(),
    };

    this.store.appendMessage(chatId, userMessage);
    this.store.appendMessage(chatId, assistantMessage);

    if (chat.title === 'New Chat' && chat.messages.length === 0) {
      const autoTitle = content.length > 48 ? `${content.slice(0, 45).trimEnd()}...` : content;
      this.store.updateChat(chatId, { title: autoTitle });
    }

    let activeSession: EngineSessionPort | null = null;
    let aborted = false;

    const run = this.runManager.startRun({
      chatId,
      messageId: assistantMessageId,
      trigger: 'user',
      onAbort: async () => {
        aborted = true;
        await activeSession?.abort();
      },
    });

    const emitAndRecord = (event: ChatStreamEvent) => {
      this.runManager.recordEvent(run.runId, event);
      emit(event);
    };

    emitAndRecord({
      type: 'run_started',
      chatId,
      messageId: assistantMessageId,
      createdAt: assistantMessage.createdAt,
    });

    let finishedStatus: 'completed' | 'failed' | 'cancelled' = 'failed';
    let lastTurnText = '';
    let lastTurnSteps = assistantMessage.steps ?? [];
    let lastTurnBlocks = assistantMessage.blocks ?? [];

    try {
      const session = await this.enginePool.acquire({
        chatId: chat.id,
        cwd: chat.workspacePath,
        sessionFile: chat.piSessionFile,
      });
      activeSession = session;
      this.activeSessionsByChat.set(chatId, session);

      await session.syncModel(activeModel, chat.thinkingLevel);

      session.setUiHandler({
        onStatus: (key, text) => {
          emitAndRecord({ type: 'status_updated', chatId, key, text });
        },
        onWidget: (key, lines, placement) => {
          emitAndRecord({ type: 'widget_updated', chatId, key, lines, placement });
        },
        onNotify: (message, notifyType) => {
          emitAndRecord({ type: 'notify', chatId, message, notifyType });
        },
        onUiPrompt: (prompt) =>
          new Promise<PiUiPromptResponse>((resolve) => {
            this.runManager.registerPendingPrompt(run.runId, prompt, resolve);
            emitAndRecord({ type: 'ui_prompt', chatId, prompt });
          }),
      });

      const turn = await session.runTurn({
        messageId: assistantMessageId,
        content,
        contextWindow: activeModel.contextWindow ?? null,
        onEvent: (ev) => {
          if (ev.type === 'context_updated') {
            if (ev.usage) {
              this.contextUsageByChat.set(chatId, ev.usage);
            } else {
              this.contextUsageByChat.delete(chatId);
            }
          }
          emitAndRecord(ev);
        },
      });
      lastTurnText = turn.text;
      lastTurnSteps = turn.steps;
      lastTurnBlocks = turn.blocks ?? [];

      if (!turn.failedWithException) {
        const postUsage = session.getContextUsage();
        if (postUsage) {
          this.contextUsageByChat.set(chatId, postUsage);
          emitAndRecord({ type: 'context_updated', chatId, usage: postUsage });
        }

        if (session.sessionFile && session.sessionFile !== chat.piSessionFile) {
          this.store.updateChat(chatId, { piSessionFile: session.sessionFile });
        }
      }

      if (aborted || turn.aborted) {
        finishedStatus = 'cancelled';
        this.finalizeAssistantMessage(chatId, assistantMessage, {
          content: turn.text,
          status: 'cancelled',
          steps: turn.steps,
          blocks: turn.blocks,
        });
        emitAndRecord({ type: 'run_cancelled', chatId, messageId: assistantMessageId });
      } else if (turn.error) {
        finishedStatus = 'failed';
        this.finalizeAssistantMessage(chatId, assistantMessage, {
          content: turn.text,
          status: 'failed',
          steps: turn.steps,
          blocks: turn.blocks,
          error: turn.error,
        });
        emitAndRecord({
          type: 'run_failed',
          chatId,
          messageId: assistantMessageId,
          error: turn.error,
        });
      } else {
        finishedStatus = 'completed';
        this.finalizeAssistantMessage(chatId, assistantMessage, {
          content: turn.text,
          status: 'completed',
          steps: turn.steps,
          blocks: turn.blocks,
        });
        emitAndRecord({ type: 'run_completed', chatId, messageId: assistantMessageId });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Engine turn execution failed.';
      finishedStatus = aborted ? 'cancelled' : 'failed';
      this.finalizeAssistantMessage(chatId, assistantMessage, {
        content: lastTurnText,
        status: finishedStatus,
        steps: lastTurnSteps,
        blocks: lastTurnBlocks,
        ...(finishedStatus === 'cancelled' ? {} : { error: msg }),
      });
      if (finishedStatus === 'cancelled') {
        emitAndRecord({ type: 'run_cancelled', chatId, messageId: assistantMessageId });
      } else {
        emitAndRecord({ type: 'run_failed', chatId, messageId: assistantMessageId, error: msg });
      }
    } finally {
      activeSession?.setUiHandler(null);
      this.activeSessionsByChat.delete(chatId);
      this.runManager.finishRun(run.runId, finishedStatus);
      releaseSlot();
    }
  }

  async steer(chatId: string, content: string): Promise<void> {
    if (!this.runManager.isChatBusy(chatId)) {
      throw new ConflictError('No active streaming turn to steer.');
    }
    const session = this.activeSessionsByChat.get(chatId);
    if (!session) {
      throw new ConflictError('No active streaming session to steer.');
    }
    await session.steer(content.trim());
  }

  async followUp(chatId: string, content: string): Promise<void> {
    if (!this.runManager.isChatBusy(chatId)) {
      throw new ConflictError('No active streaming turn to queue a follow-up.');
    }
    const session = this.activeSessionsByChat.get(chatId);
    if (!session) {
      throw new ConflictError('No active streaming session to queue a follow-up.');
    }
    await session.followUp(content.trim());
  }

  async clearQueue(chatId: string): Promise<{ steering: string[]; followUp: string[] }> {
    const session = this.activeSessionsByChat.get(chatId);
    if (!this.runManager.isChatBusy(chatId) || !session) {
      return { steering: [], followUp: [] };
    }
    return session.clearQueue();
  }

  async cancel(chatId: string): Promise<void> {
    await this.runManager.cancelChatRun(chatId);
  }

  respondToUiPrompt(
    chatId: string,
    response: PiUiPromptResponse,
    emit: (event: ChatStreamEvent) => void,
  ): void {
    const runId = this.runManager.resolvePendingPrompt(chatId, response);
    const event: ChatStreamEvent = {
      type: 'ui_prompt_resolved',
      chatId,
      promptId: response.promptId,
    };
    this.runManager.recordEvent(runId, event);
    emit(event);
  }

  private finalizeAssistantMessage(
    chatId: string,
    base: ChatMessage,
    update: Pick<ChatMessage, 'content' | 'status' | 'steps' | 'blocks' | 'error'>,
  ): void {
    this.store.updateMessage(chatId, {
      ...base,
      content: update.content,
      status: update.status,
      steps: update.steps,
      blocks: update.blocks,
      error: update.error,
    });
  }

  private async validateWorkspace(rawPath: string): Promise<string> {
    const resolved = path.resolve(rawPath);
    let stat;
    try {
      stat = await fs.stat(resolved);
    } catch {
      throw new ValidationError(`Workspace directory does not exist: ${resolved}`);
    }
    if (!stat.isDirectory()) {
      throw new ValidationError(`Workspace path is not a directory: ${resolved}`);
    }
    return resolved;
  }
}
