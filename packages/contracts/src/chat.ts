import type { PiQueueState, PiThinkingLevel } from './pi.js';

export type RunStatus = 'idle' | 'streaming' | 'completed' | 'failed' | 'cancelled';

export type StepKind = 'thinking' | 'tool_call' | 'compaction' | 'retry' | 'system';

export type StepStatus = 'running' | 'completed' | 'failed';

export interface ExecutionStep {
  id: string;
  kind: StepKind;
  label: string;
  detail?: string;
  status: StepStatus;
  durationMs?: number;
  toolName?: string;
  argsSummary?: string;
  output?: string;
  diff?: string;
  isError?: boolean;
}

export type ChatMessageBlock =
  | { id: string; type: 'text'; content: string }
  | { id: string; type: 'trace'; steps: ExecutionStep[] };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  status?: RunStatus;
  steps?: ExecutionStep[];
  blocks?: ChatMessageBlock[];
  error?: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  workspacePath: string;
  thinkingLevel: PiThinkingLevel;
  updatedAt: string;
  preview: string;
  messageCount: number;
}

export interface ChatThread {
  id: string;
  title: string;
  workspacePath: string;
  thinkingLevel: PiThinkingLevel;
  piSessionFile?: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ChatConfigUpdate {
  title?: string;
  workspacePath?: string;
  thinkingLevel?: PiThinkingLevel;
}

export type PiUiPrompt =
  | {
      id: string;
      chatId: string;
      method: 'select';
      title: string;
      options: string[];
      timeout?: number;
    }
  | {
      id: string;
      chatId: string;
      method: 'confirm';
      title: string;
      message: string;
      timeout?: number;
    }
  | {
      id: string;
      chatId: string;
      method: 'input';
      title: string;
      placeholder?: string;
      timeout?: number;
    }
  | {
      id: string;
      chatId: string;
      method: 'editor';
      title: string;
      prefill?: string;
    };

export type PiUiPromptResponse =
  | { promptId: string; value: string }
  | { promptId: string; confirmed: boolean }
  | { promptId: string; cancelled: true };

/**
 * Current context-window fill for a chat session, mirroring Pi's `contextUsage`
 * from `get_session_stats`. `tokens` and `percent` are null when unknown
 * (e.g. immediately after compaction); `contextWindow` is null when no model window is known.
 */
export interface ContextUsage {
  tokens: number | null;
  contextWindow: number | null;
  percent: number | null;
}

export type ChatStreamEvent =
  | { type: 'run_started'; chatId: string; messageId: string; createdAt: string }
  | { type: 'step_updated'; chatId: string; messageId: string; step: ExecutionStep }
  | { type: 'token_delta'; chatId: string; messageId: string; delta: string; blockId?: string }
  | { type: 'thinking_delta'; chatId: string; messageId: string; stepId: string; delta: string }
  | { type: 'status_updated'; chatId: string; key: string; text: string | undefined }
  | {
      type: 'widget_updated';
      chatId: string;
      key: string;
      lines: string[] | undefined;
      placement?: 'aboveEditor' | 'belowEditor';
    }
  | { type: 'notify'; chatId: string; message: string; notifyType: 'info' | 'warning' | 'error' }
  | { type: 'queue_updated'; chatId: string; queue: PiQueueState }
  | { type: 'context_updated'; chatId: string; usage: ContextUsage | null }
  | { type: 'ui_prompt'; chatId: string; prompt: PiUiPrompt }
  | { type: 'ui_prompt_resolved'; chatId: string; promptId: string }
  | { type: 'run_completed'; chatId: string; messageId: string }
  | { type: 'run_failed'; chatId: string; messageId: string; error: string }
  | { type: 'run_cancelled'; chatId: string; messageId: string };
