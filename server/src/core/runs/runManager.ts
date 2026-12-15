import crypto from 'node:crypto';
import type { ChatStreamEvent, PiUiPrompt, PiUiPromptResponse } from '@signature-harness/contracts';
import { ConflictError, NotFoundError } from '../errors.js';
import type {
  ActiveRunRecord,
  RunManagerPort,
  RunStatusState,
  RunTrigger,
  StartRunInput,
} from '../ports/runManagerPort.js';

export const DEFAULT_MAX_REPLAY_EVENTS = 500;

interface InternalRunEntry {
  record: ActiveRunRecord;
  pendingPromptIds: Set<string>;
  promptResolvers: Map<string, (response: PiUiPromptResponse) => void>;
  replayEvents: ChatStreamEvent[];
  childRunIds: Set<string>;
  onAbort: () => Promise<void> | void;
  aborting: boolean;
}

/**
 * Coordinates active interactive and background runs, bounded event replay,
 * pending UI prompts, and hierarchical parent-to-child cancellation.
 */
export class RunManager implements RunManagerPort {
  readonly id = 'runs';

  private readonly maxReplayEvents: number;
  private readonly runs = new Map<string, InternalRunEntry>();
  private readonly activeRunByChat = new Map<string, string>();

  constructor(options: { maxReplayEvents?: number } = {}) {
    this.maxReplayEvents = options.maxReplayEvents ?? DEFAULT_MAX_REPLAY_EVENTS;
  }

  busyReason(): string | null {
    if (this.runs.size === 0) return null;
    return 'A coding run is currently active. Stop or wait for it to finish first.';
  }

  hasActiveRuns(): boolean {
    return this.runs.size > 0;
  }

  isChatBusy(chatId: string): boolean {
    const runId = this.activeRunByChat.get(chatId);
    return runId !== undefined && this.runs.has(runId);
  }

  getActiveRunForChat(chatId: string): ActiveRunRecord | undefined {
    const runId = this.activeRunByChat.get(chatId);
    if (!runId) return undefined;
    return this.runs.get(runId)?.record;
  }

  listActiveRuns(): readonly ActiveRunRecord[] {
    return Array.from(this.runs.values(), (entry) => entry.record);
  }

  startRun(input: StartRunInput): ActiveRunRecord {
    const trigger: RunTrigger = input.trigger ?? 'user';
    if (trigger === 'user' && this.isChatBusy(input.chatId)) {
      throw new ConflictError('A turn is already streaming in this chat. Use Steer or Follow-up.');
    }

    const runId = crypto.randomUUID();
    const pendingPromptIds = new Set<string>();
    const record: ActiveRunRecord = {
      runId,
      chatId: input.chatId,
      messageId: input.messageId,
      ...(input.parentRunId ? { parentRunId: input.parentRunId } : {}),
      trigger,
      status: 'running',
      startedAt: new Date().toISOString(),
      pendingPromptIds,
    };

    const entry: InternalRunEntry = {
      record,
      pendingPromptIds,
      promptResolvers: new Map(),
      replayEvents: [],
      childRunIds: new Set(),
      onAbort: input.onAbort,
      aborting: false,
    };

    this.runs.set(runId, entry);
    if (!input.parentRunId) {
      this.activeRunByChat.set(input.chatId, runId);
    } else {
      this.runs.get(input.parentRunId)?.childRunIds.add(runId);
    }

    return record;
  }

  recordEvent(runId: string, event: ChatStreamEvent): void {
    const entry = this.runs.get(runId);
    if (!entry) return;
    entry.replayEvents.push(event);
    if (entry.replayEvents.length > this.maxReplayEvents) {
      entry.replayEvents.shift();
    }
  }

  getReplayEvents(runId: string): readonly ChatStreamEvent[] {
    return this.runs.get(runId)?.replayEvents ?? [];
  }

  registerPendingPrompt(
    runId: string,
    prompt: PiUiPrompt,
    resolve: (response: PiUiPromptResponse) => void,
  ): void {
    const entry = this.runs.get(runId);
    if (!entry) {
      resolve({ promptId: prompt.id, cancelled: true });
      return;
    }
    entry.pendingPromptIds.add(prompt.id);
    entry.promptResolvers.set(prompt.id, resolve);
    entry.record.status = 'waiting_for_input';
  }

  resolvePendingPrompt(chatId: string, response: PiUiPromptResponse): string {
    const run = this.getActiveRunForChat(chatId);
    if (!run) {
      throw new ConflictError('No active session waiting for UI input.');
    }
    const entry = this.runs.get(run.runId);
    if (!entry || !entry.pendingPromptIds.has(response.promptId)) {
      throw new NotFoundError(`UI prompt "${response.promptId}" not found.`);
    }

    const resolver = entry.promptResolvers.get(response.promptId);
    entry.pendingPromptIds.delete(response.promptId);
    entry.promptResolvers.delete(response.promptId);
    if (entry.pendingPromptIds.size === 0 && entry.record.status === 'waiting_for_input') {
      entry.record.status = 'running';
    }
    resolver?.(response);
    return run.runId;
  }

  async cancelRun(runId: string): Promise<void> {
    const entry = this.runs.get(runId);
    if (!entry || entry.aborting) return;
    entry.aborting = true;

    const childIds = Array.from(entry.childRunIds);
    await Promise.all(childIds.map((childId) => this.cancelRun(childId)));

    for (const [promptId, resolve] of entry.promptResolvers.entries()) {
      entry.pendingPromptIds.delete(promptId);
      resolve({ promptId, cancelled: true });
    }
    entry.promptResolvers.clear();

    await Promise.resolve(entry.onAbort()).catch(() => {});
  }

  async cancelChatRun(chatId: string): Promise<boolean> {
    const runId = this.activeRunByChat.get(chatId);
    if (!runId) return false;
    await this.cancelRun(runId);
    return true;
  }

  async cancelAll(): Promise<void> {
    const roots = Array.from(this.runs.values())
      .filter((entry) => !entry.record.parentRunId)
      .map((entry) => entry.record.runId);
    await Promise.all(roots.map((runId) => this.cancelRun(runId)));
    const remaining = Array.from(this.runs.keys());
    await Promise.all(remaining.map((runId) => this.cancelRun(runId)));
  }

  finishRun(
    runId: string,
    status: Extract<RunStatusState, 'completed' | 'failed' | 'cancelled'>,
  ): void {
    const entry = this.runs.get(runId);
    if (!entry) return;
    entry.record.status = status;

    for (const [promptId, resolve] of entry.promptResolvers.entries()) {
      entry.pendingPromptIds.delete(promptId);
      resolve({ promptId, cancelled: true });
    }
    entry.promptResolvers.clear();

    if (entry.record.parentRunId) {
      this.runs.get(entry.record.parentRunId)?.childRunIds.delete(runId);
    }
    if (this.activeRunByChat.get(entry.record.chatId) === runId) {
      this.activeRunByChat.delete(entry.record.chatId);
    }
    this.runs.delete(runId);
  }
}
