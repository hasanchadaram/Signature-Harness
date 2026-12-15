import type { ChatStreamEvent, PiUiPrompt, PiUiPromptResponse } from '@signature-harness/contracts';
import type { BusyGuard } from '../extensions/contracts.js';

export type RunTrigger = 'user' | 'subagent' | 'schedule' | 'event';

export type RunStatusState =
  | 'running'
  | 'waiting_for_input'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface ActiveRunRecord {
  readonly runId: string;
  readonly chatId: string;
  readonly messageId: string;
  readonly parentRunId?: string;
  readonly trigger: RunTrigger;
  status: RunStatusState;
  readonly startedAt: string;
  readonly pendingPromptIds: ReadonlySet<string>;
}

export interface StartRunInput {
  chatId: string;
  messageId: string;
  trigger?: RunTrigger;
  parentRunId?: string;
  onAbort: () => Promise<void> | void;
}

/**
 * Tracks active and child runs, replayable events, pending UI prompts,
 * and hierarchical cancellation for interactive and Always-On execution.
 */
export interface RunManagerPort extends BusyGuard {
  startRun(input: StartRunInput): ActiveRunRecord;
  recordEvent(runId: string, event: ChatStreamEvent): void;
  getReplayEvents(runId: string): readonly ChatStreamEvent[];
  registerPendingPrompt(
    runId: string,
    prompt: PiUiPrompt,
    resolve: (response: PiUiPromptResponse) => void,
  ): void;
  resolvePendingPrompt(chatId: string, response: PiUiPromptResponse): string;
  cancelRun(runId: string): Promise<void>;
  cancelChatRun(chatId: string): Promise<boolean>;
  cancelAll(): Promise<void>;
  finishRun(runId: string, status: Extract<RunStatusState, 'completed' | 'failed' | 'cancelled'>): void;
  getActiveRunForChat(chatId: string): ActiveRunRecord | undefined;
  hasActiveRuns(): boolean;
  isChatBusy(chatId: string): boolean;
  listActiveRuns(): readonly ActiveRunRecord[];
}
