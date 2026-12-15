import type {
  ChatMessageBlock,
  ChatStreamEvent,
  ExecutionStep,
} from '@signature-harness/contracts';
import type { AgentSessionEvent } from '@signature-harness/engine';
import { buildContextUsage } from '../../core/domain/contextUsage.js';

export const MAX_STREAM_STEP_OUTPUT_CHARS = 16_384;
export const MAX_FINAL_STEP_OUTPUT_CHARS = 32_768;
export const MAX_FINAL_STEP_DIFF_CHARS = 40_000;
export const MAX_THINKING_DETAIL_CHARS = 65_536;
export const DEFAULT_TOOL_UPDATE_THROTTLE_MS = 120;

export interface EngineTurnEventMapperOptions {
  contextWindow?: number | null;
  toolUpdateThrottleMs?: number;
  now?: () => number;
}

/**
 * Matches `@signature-harness/engine` (`calculateContextTokens`): prefers `usage.totalTokens`
 * when positive/finite, otherwise sums `input + output + cacheRead + cacheWrite`.
 * Returns `null` when usage is absent or all-zero.
 */
export function calculateContextTokens(usage: unknown): number | null {
  if (!usage || typeof usage !== 'object') return null;
  const u = usage as Record<string, unknown>;
  const totalTokens =
    typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens) ? u.totalTokens : 0;
  if (totalTokens > 0) {
    return totalTokens;
  }
  const input = typeof u.input === 'number' && Number.isFinite(u.input) ? u.input : 0;
  const output = typeof u.output === 'number' && Number.isFinite(u.output) ? u.output : 0;
  const cacheRead = typeof u.cacheRead === 'number' && Number.isFinite(u.cacheRead) ? u.cacheRead : 0;
  const cacheWrite =
    typeof u.cacheWrite === 'number' && Number.isFinite(u.cacheWrite) ? u.cacheWrite : 0;
  const sum = input + output + cacheRead + cacheWrite;
  return sum > 0 ? sum : null;
}

function truncateTailText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  return `… [truncated ${omitted} earlier chars] …\n${text.slice(-maxChars)}`;
}

function truncateHeadTailText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  const headLen = Math.floor(maxChars * 0.375);
  const tailLen = maxChars - headLen;
  return `${text.slice(0, headLen)}\n… [truncated ${omitted} chars] …\n${text.slice(-tailLen)}`;
}

function truncateHeadText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n… [truncated ${omitted} more chars]`;
}

function extractTextContent(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const item of content) {
    if (item && typeof item === 'object' && (item as { type?: unknown }).type === 'text') {
      const text = (item as { text?: unknown }).text;
      if (typeof text === 'string' && text) {
        parts.push(text);
      }
    }
  }
  return parts.join('\n');
}

function summarizeToolArgs(toolName: string, args: unknown): string | undefined {
  if (!args || typeof args !== 'object') return undefined;
  const record = args as Record<string, unknown>;

  if (typeof record.command === 'string') return record.command;
  if (typeof record.path === 'string') {
    const start = typeof record.offset === 'number' ? record.offset : undefined;
    const limit = typeof record.limit === 'number' ? record.limit : undefined;
    if (start !== undefined && limit !== undefined) {
      return `${record.path} (${start}..${start + limit - 1})`;
    }
    return record.path;
  }
  if (typeof record.pattern === 'string') {
    return record.path ? `${record.pattern} in ${String(record.path)}` : record.pattern;
  }
  if (typeof record.query === 'string') return record.query;
  if (typeof record.url === 'string') return record.url;

  const keys = Object.keys(record);
  if (keys.length === 0) return undefined;
  const serialized = JSON.stringify(record);
  return serialized.length > 160 ? `${toolName}(${serialized.slice(0, 157)}...)` : serialized;
}

function extractDiff(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  const details = (result as { details?: unknown }).details;
  if (!details || typeof details !== 'object') return undefined;
  const diff = (details as { diff?: unknown }).diff;
  return typeof diff === 'string' && diff.trim() ? diff : undefined;
}

/**
 * Stateful per-turn mapper translating in-process `AgentSessionEvent` frames into
 * Signature Harness `ChatStreamEvent`s while keeping step timing and accumulated state.
 */
export class EngineTurnEventMapper {
  private readonly chatId: string;
  private readonly messageId: string;
  private readonly contextWindow: number | null;
  private readonly toolUpdateThrottleMs: number;
  private readonly now: () => number;
  private readonly stepsById = new Map<string, ExecutionStep>();
  private readonly messageBlocks: ChatMessageBlock[] = [];
  private readonly stepBlockIndexById = new Map<string, number>();
  private readonly textBlockIndexById = new Map<string, number>();
  private readonly toolStartTimes = new Map<string, number>();
  private readonly lastToolUpdateEmitAt = new Map<string, number>();
  private thinkingCounter = 0;
  private traceCounter = 0;
  private textCounter = 0;
  private compactionCounter = 0;
  private retryCounter = 0;
  private activeThinkingId: string | null = null;
  private activeCompactionId: string | null = null;
  private activeRetryId: string | null = null;
  private activeTextBlockId: string | null = null;
  private pendingLeadingText = '';
  private lastContextTokens: number | null = null;
  private failedError: string | null = null;
  private sawSettled = false;
  private aborted = false;

  constructor(chatId: string, messageId: string, options: EngineTurnEventMapperOptions = {}) {
    this.chatId = chatId;
    this.messageId = messageId;
    this.contextWindow = options.contextWindow ?? null;
    this.toolUpdateThrottleMs = options.toolUpdateThrottleMs ?? DEFAULT_TOOL_UPDATE_THROTTLE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  get text(): string {
    for (let i = this.messageBlocks.length - 1; i >= 0; i -= 1) {
      const block = this.messageBlocks[i];
      if (block.type === 'text' && block.content.trim().length > 0) {
        return block.content;
      }
    }
    return '';
  }

  get steps(): ExecutionStep[] {
    return Array.from(this.stepsById.values());
  }

  get blocks(): ChatMessageBlock[] {
    return this.messageBlocks.map((block) =>
      block.type === 'trace' ? { ...block, steps: [...block.steps] } : { ...block },
    );
  }

  get error(): string | null {
    return this.failedError;
  }

  get contextTokens(): number | null {
    return this.lastContextTokens;
  }

  get isSettled(): boolean {
    return this.sawSettled;
  }

  get wasAborted(): boolean {
    return this.aborted;
  }

  mapEvent(raw: AgentSessionEvent): ChatStreamEvent[] {
    const out: ChatStreamEvent[] = [];

    switch (raw.type) {
      case 'message_update': {
        const ame = raw.assistantMessageEvent as unknown as Record<string, unknown> | undefined;
        if (!ame || typeof ame.type !== 'string') break;

        if (ame.type === 'text_start' || ame.type === 'text_end') {
          this.closeActiveTextBlock();
        } else if (ame.type === 'text_delta' && typeof ame.delta === 'string') {
          const recorded = this.recordTextDelta(ame.delta);
          if (recorded) {
            out.push({
              type: 'token_delta',
              chatId: this.chatId,
              messageId: this.messageId,
              blockId: recorded.blockId,
              delta: recorded.delta,
            });
          }
        } else if (ame.type === 'thinking_start') {
          this.closeActiveTextBlock();
          this.thinkingCounter += 1;
          const stepId = `thinking-${this.thinkingCounter}`;
          this.activeThinkingId = stepId;
          const step: ExecutionStep = {
            id: stepId,
            kind: 'thinking',
            label: 'Reasoning',
            detail: '',
            status: 'running',
          };
          this.recordStep(step);
          out.push({
            type: 'step_updated',
            chatId: this.chatId,
            messageId: this.messageId,
            step,
          });
        } else if (ame.type === 'thinking_delta' && typeof ame.delta === 'string') {
          if (!this.activeThinkingId) {
            this.closeActiveTextBlock();
            this.thinkingCounter += 1;
            this.activeThinkingId = `thinking-${this.thinkingCounter}`;
            const step: ExecutionStep = {
              id: this.activeThinkingId,
              kind: 'thinking',
              label: 'Reasoning',
              detail: '',
              status: 'running',
            };
            this.recordStep(step);
          }
          const current = this.stepsById.get(this.activeThinkingId)!;
          const updated: ExecutionStep = {
            ...current,
            detail: `${current.detail ?? ''}${ame.delta}`,
          };
          this.recordStep(updated);
          out.push({
            type: 'thinking_delta',
            chatId: this.chatId,
            messageId: this.messageId,
            stepId: this.activeThinkingId,
            delta: ame.delta,
          });
        } else if (ame.type === 'thinking_end') {
          if (this.activeThinkingId) {
            const current = this.stepsById.get(this.activeThinkingId);
            if (current) {
              const boundedDetail =
                typeof current.detail === 'string' && current.detail.length > MAX_THINKING_DETAIL_CHARS
                  ? truncateHeadText(current.detail, MAX_THINKING_DETAIL_CHARS)
                  : current.detail;
              const completed: ExecutionStep = {
                ...current,
                ...(boundedDetail !== undefined ? { detail: boundedDetail } : {}),
                status: 'completed',
              };
              this.recordStep(completed);
              out.push({
                type: 'step_updated',
                chatId: this.chatId,
                messageId: this.messageId,
                step: completed,
              });
            }
            this.activeThinkingId = null;
          }
        } else if (ame.type === 'error') {
          const msg =
            (ame.error as { errorMessage?: unknown } | undefined)?.errorMessage ??
            'Model inference failed.';
          this.failedError = String(msg);
        }
        break;
      }

      case 'tool_execution_start': {
        this.closeActiveTextBlock();
        const currentTime = this.now();
        const toolCallId = String(raw.toolCallId ?? `tool-${currentTime}`);
        const toolName = String(raw.toolName ?? 'tool');
        this.toolStartTimes.set(toolCallId, currentTime);
        const step: ExecutionStep = {
          id: toolCallId,
          kind: 'tool_call',
          label: toolName,
          toolName,
          argsSummary: summarizeToolArgs(toolName, raw.args),
          status: 'running',
        };
        this.recordStep(step);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step,
        });
        break;
      }

      case 'tool_execution_update': {
        const toolCallId = String(raw.toolCallId ?? '');
        const existing = this.stepsById.get(toolCallId);
        if (!existing) break;
        const rawOutput = extractTextContent(raw.partialResult);
        if (!rawOutput) break;
        const output = truncateTailText(rawOutput, MAX_STREAM_STEP_OUTPUT_CHARS);
        if (output === existing.output) break;
        const updated: ExecutionStep = {
          ...existing,
          output,
        };
        this.recordStep(updated);
        const currentTime = this.now();
        const lastEmit = this.lastToolUpdateEmitAt.get(toolCallId);
        if (lastEmit !== undefined && currentTime - lastEmit < this.toolUpdateThrottleMs) {
          break;
        }
        this.lastToolUpdateEmitAt.set(toolCallId, currentTime);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step: updated,
        });
        break;
      }

      case 'tool_execution_end': {
        const currentTime = this.now();
        const toolCallId = String(raw.toolCallId ?? '');
        const toolName = String(raw.toolName ?? 'tool');
        const startedAt = this.toolStartTimes.get(toolCallId);
        const durationMs =
          startedAt !== undefined ? Math.max(0, currentTime - startedAt) : undefined;
        this.toolStartTimes.delete(toolCallId);
        this.lastToolUpdateEmitAt.delete(toolCallId);
        const existing = this.stepsById.get(toolCallId);
        const isError = Boolean(raw.isError);
        const rawOutput = extractTextContent(raw.result);
        const output = rawOutput
          ? truncateHeadTailText(rawOutput, MAX_FINAL_STEP_OUTPUT_CHARS)
          : existing?.output
            ? truncateHeadTailText(existing.output, MAX_FINAL_STEP_OUTPUT_CHARS)
            : undefined;
        const rawDiff = extractDiff(raw.result);
        const diff = rawDiff ? truncateHeadText(rawDiff, MAX_FINAL_STEP_DIFF_CHARS) : undefined;
        const updated: ExecutionStep = {
          id: toolCallId || `tool-${currentTime}`,
          kind: 'tool_call',
          label: existing?.label ?? toolName,
          toolName: existing?.toolName ?? toolName,
          argsSummary: existing?.argsSummary,
          status: isError ? 'failed' : 'completed',
          isError,
          ...(durationMs !== undefined ? { durationMs } : {}),
          ...(output ? { output } : {}),
          ...(diff ? { diff } : {}),
        };
        this.recordStep(updated);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step: updated,
        });
        break;
      }

      case 'compaction_start': {
        this.closeActiveTextBlock();
        const stepId = `compaction-${++this.compactionCounter}`;
        this.activeCompactionId = stepId;
        const step: ExecutionStep = {
          id: stepId,
          kind: 'compaction',
          label: 'Compacting context',
          detail: `Reason: ${String(raw.reason ?? 'threshold')}`,
          status: 'running',
        };
        this.recordStep(step);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step,
        });
        break;
      }

      case 'compaction_end': {
        const stepId = this.activeCompactionId ?? `compaction-${++this.compactionCounter}`;
        this.activeCompactionId = null;
        const prev = this.stepsById.get(stepId);
        const step: ExecutionStep = {
          id: stepId,
          kind: 'compaction',
          label: raw.aborted ? 'Compaction aborted' : 'Context compacted',
          detail: raw.errorMessage
            ? String(raw.errorMessage)
            : (prev?.detail ?? 'Completed compaction'),
          status: raw.errorMessage ? 'failed' : 'completed',
        };
        this.recordStep(step);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step,
        });
        if (!raw.aborted && !raw.errorMessage) {
          this.lastContextTokens = null;
          out.push({
            type: 'context_updated',
            chatId: this.chatId,
            usage: buildContextUsage(null, this.contextWindow),
          });
        }
        break;
      }

      case 'auto_retry_start': {
        this.closeActiveTextBlock();
        const stepId = `retry-${++this.retryCounter}`;
        this.activeRetryId = stepId;
        const step: ExecutionStep = {
          id: stepId,
          kind: 'retry',
          label: `Retry attempt ${String(raw.attempt ?? 1)}/${String(raw.maxAttempts ?? '?')}`,
          detail: typeof raw.errorMessage === 'string' ? raw.errorMessage : undefined,
          status: 'running',
        };
        this.recordStep(step);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step,
        });
        break;
      }

      case 'auto_retry_end': {
        const attempt = String(raw.attempt ?? 1);
        const stepId = this.activeRetryId ?? `retry-${attempt}`;
        this.activeRetryId = null;
        const prev = this.stepsById.get(stepId);
        const step: ExecutionStep = {
          id: stepId,
          kind: 'retry',
          label: prev?.label ?? `Retry attempt ${attempt}`,
          detail: typeof raw.finalError === 'string' ? raw.finalError : prev?.detail,
          status: raw.success ? 'completed' : 'failed',
        };
        this.recordStep(step);
        out.push({
          type: 'step_updated',
          chatId: this.chatId,
          messageId: this.messageId,
          step,
        });
        break;
      }

      case 'queue_update': {
        const steering = Array.isArray(raw.steering) ? raw.steering.map(String) : [];
        const followUp = Array.isArray(raw.followUp) ? raw.followUp.map(String) : [];
        out.push({
          type: 'queue_updated',
          chatId: this.chatId,
          queue: { steering, followUp },
        });
        break;
      }

      case 'message_end': {
        const message = raw.message as
          | { role?: unknown; stopReason?: unknown; usage?: unknown }
          | undefined;
        if (message?.role !== 'assistant') break;
        this.closeActiveTextBlock();
        if (message.stopReason === 'aborted' || message.stopReason === 'error') break;
        const tokens = calculateContextTokens(message.usage);
        if (tokens !== null) {
          this.lastContextTokens = tokens;
          out.push({
            type: 'context_updated',
            chatId: this.chatId,
            usage: buildContextUsage(tokens, this.contextWindow),
          });
        }
        break;
      }

      case 'agent_settled': {
        this.sawSettled = true;
        this.aborted = Boolean(raw.aborted);
        break;
      }
    }

    return out;
  }

  private closeActiveTextBlock(): void {
    this.activeTextBlockId = null;
    this.pendingLeadingText = '';
  }

  private recordStep(step: ExecutionStep): void {
    this.stepsById.set(step.id, step);
    const existingBlockIndex = this.stepBlockIndexById.get(step.id);
    if (existingBlockIndex !== undefined) {
      const block = this.messageBlocks[existingBlockIndex];
      if (block?.type === 'trace') {
        const stepIndex = block.steps.findIndex((s) => s.id === step.id);
        if (stepIndex !== -1) {
          block.steps[stepIndex] = step;
          return;
        }
      }
    }

    const lastIndex = this.messageBlocks.length - 1;
    const lastBlock = lastIndex >= 0 ? this.messageBlocks[lastIndex] : undefined;
    if (lastBlock?.type === 'trace') {
      lastBlock.steps.push(step);
      this.stepBlockIndexById.set(step.id, lastIndex);
      return;
    }

    const newIndex = this.messageBlocks.length;
    this.messageBlocks.push({
      id: `trace-${++this.traceCounter}`,
      type: 'trace',
      steps: [step],
    });
    this.stepBlockIndexById.set(step.id, newIndex);
  }

  private recordTextDelta(delta: string): { blockId: string; delta: string } | null {
    if (this.activeTextBlockId === null) {
      this.pendingLeadingText += delta;
      if (this.pendingLeadingText.trim().length === 0) {
        return null;
      }
      const blockId = `text-${++this.textCounter}`;
      const emitted = this.pendingLeadingText;
      this.pendingLeadingText = '';
      this.activeTextBlockId = blockId;
      const index = this.messageBlocks.length;
      this.messageBlocks.push({ id: blockId, type: 'text', content: emitted });
      this.textBlockIndexById.set(blockId, index);
      return { blockId, delta: emitted };
    }

    const index = this.textBlockIndexById.get(this.activeTextBlockId);
    if (index === undefined) return null;
    const block = this.messageBlocks[index];
    if (block?.type !== 'text') return null;
    this.messageBlocks[index] = { ...block, content: `${block.content}${delta}` };
    return { blockId: this.activeTextBlockId, delta };
  }
}
