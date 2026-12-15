import type {
  ChatMessage,
  ChatMessageBlock,
  ChatStreamEvent,
  ChatThread,
  ExecutionStep,
} from '@/core/domain/chat';
import { getFinalResponseText } from './messageBlocks';

const IMMEDIATE_EVENT_TYPES = new Set<ChatStreamEvent['type']>([
  'run_started',
  'run_completed',
  'run_cancelled',
  'run_failed',
  'ui_prompt',
  'ui_prompt_resolved',
]);

export interface FrameSchedulerOptions {
  scheduleFrame?: (cb: () => void) => number;
  cancelFrame?: (handle: number) => void;
}

export interface FrameEventCoalescer {
  enqueue(event: ChatStreamEvent): void;
  flush(): void;
  clear(): void;
}

function defaultScheduleFrame(cb: () => void): number {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return globalThis.requestAnimationFrame(() => cb());
  }
  return globalThis.setTimeout(cb, 16) as unknown as number;
}

function defaultCancelFrame(handle: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(handle);
  } else {
    globalThis.clearTimeout(handle);
  }
}

/**
 * Coalesces high-frequency WebSocket stream deltas to at most one flush per
 * animation frame while flushing lifecycle boundaries and UI prompts immediately.
 */
export function createFrameEventCoalescer(
  onFlush: (events: ChatStreamEvent[]) => void,
  options: FrameSchedulerOptions = {},
): FrameEventCoalescer {
  const scheduleFrame = options.scheduleFrame ?? defaultScheduleFrame;
  const cancelFrame = options.cancelFrame ?? defaultCancelFrame;
  let queue: ChatStreamEvent[] = [];
  let frameHandle: number | null = null;

  const flush = () => {
    if (frameHandle !== null) {
      cancelFrame(frameHandle);
      frameHandle = null;
    }
    if (queue.length === 0) return;
    const batch = queue;
    queue = [];
    onFlush(batch);
  };

  const enqueue = (event: ChatStreamEvent) => {
    queue.push(event);
    if (IMMEDIATE_EVENT_TYPES.has(event.type)) {
      flush();
      return;
    }
    if (frameHandle === null) {
      frameHandle = scheduleFrame(() => {
        frameHandle = null;
        if (queue.length === 0) return;
        const batch = queue;
        queue = [];
        onFlush(batch);
      });
    }
  };

  const clear = () => {
    if (frameHandle !== null) {
      cancelFrame(frameHandle);
      frameHandle = null;
    }
    queue = [];
  };

  return { enqueue, flush, clear };
}

function nextUniqueBlockId(
  blocks: readonly ChatMessageBlock[],
  prefix: 'trace' | 'text',
): string {
  let seq = blocks.length + 1;
  while (blocks.some((b) => b.id === `${prefix}-${seq}`)) {
    seq += 1;
  }
  return `${prefix}-${seq}`;
}

/**
 * Applies a batch of message-scoped stream events in a single structural pass,
 * cloning each touched message, block, and step array at most once while preserving
 * object identity for all untouched messages, blocks, and steps.
 */
export function applyMessageEvents(thread: ChatThread, events: readonly ChatStreamEvent[]): ChatThread {
  if (events.length === 0) return thread;

  let messages: ChatMessage[] | null = null;
  const clonedMessageIndices = new Set<number>();
  const clonedStepIndicesByMessage = new Map<number, Map<string, number>>();
  const clonedBlockIndicesByMessage = new Map<number, Set<number>>();
  let mutated = false;

  const ensureMessages = (): ChatMessage[] => {
    if (!messages) {
      messages = [...thread.messages];
    }
    return messages;
  };

  const getMutableMessage = (messageId: string): { msg: ChatMessage; index: number } | null => {
    const list = messages ?? thread.messages;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) return null;
    const mutableList = ensureMessages();
    if (!clonedMessageIndices.has(idx)) {
      mutableList[idx] = { ...mutableList[idx] };
      clonedMessageIndices.add(idx);
    }
    return { msg: mutableList[idx], index: idx };
  };

  const getMutableSteps = (msg: ChatMessage, msgIndex: number): { steps: ExecutionStep[]; idToIdx: Map<string, number> } => {
    let idToIdx = clonedStepIndicesByMessage.get(msgIndex);
    if (!idToIdx) {
      const steps = msg.steps ? [...msg.steps] : [];
      msg.steps = steps;
      idToIdx = new Map<string, number>();
      for (let i = 0; i < steps.length; i += 1) {
        idToIdx.set(steps[i].id, i);
      }
      clonedStepIndicesByMessage.set(msgIndex, idToIdx);
    }
    return { steps: msg.steps!, idToIdx };
  };

  const getMutableBlocks = (
    msg: ChatMessage,
    msgIndex: number,
  ): { blocks: ChatMessageBlock[]; clonedIndices: Set<number> } => {
    let clonedIndices = clonedBlockIndicesByMessage.get(msgIndex);
    if (!clonedIndices) {
      if (msg.blocks !== undefined) {
        msg.blocks = [...msg.blocks];
      } else {
        const seed: ChatMessageBlock[] = [];
        if (msg.steps && msg.steps.length > 0) {
          seed.push({ id: 'trace-0', type: 'trace', steps: [...msg.steps] });
        }
        if (msg.content.trim().length > 0) {
          seed.push({ id: 'text-0', type: 'text', content: msg.content });
        }
        msg.blocks = seed;
      }
      clonedIndices = new Set<number>();
      clonedBlockIndicesByMessage.set(msgIndex, clonedIndices);
    }
    return { blocks: msg.blocks!, clonedIndices };
  };

  const upsertStepInBlocks = (msg: ChatMessage, msgIndex: number, step: ExecutionStep): void => {
    const { blocks, clonedIndices } = getMutableBlocks(msg, msgIndex);
    for (let b = blocks.length - 1; b >= 0; b -= 1) {
      const block = blocks[b];
      if (block.type !== 'trace') continue;
      const stepIdx = block.steps.findIndex((s) => s.id === step.id);
      if (stepIdx !== -1) {
        if (!clonedIndices.has(b)) {
          blocks[b] = { ...block, steps: [...block.steps] };
          clonedIndices.add(b);
        }
        (blocks[b] as Extract<ChatMessageBlock, { type: 'trace' }>).steps[stepIdx] = step;
        return;
      }
    }

    const lastIdx = blocks.length - 1;
    const lastBlock = lastIdx >= 0 ? blocks[lastIdx] : undefined;
    if (lastBlock?.type === 'trace') {
      if (!clonedIndices.has(lastIdx)) {
        blocks[lastIdx] = { ...lastBlock, steps: [...lastBlock.steps] };
        clonedIndices.add(lastIdx);
      }
      (blocks[lastIdx] as Extract<ChatMessageBlock, { type: 'trace' }>).steps.push(step);
      return;
    }

    blocks.push({
      id: nextUniqueBlockId(blocks, 'trace'),
      type: 'trace',
      steps: [step],
    });
    clonedIndices.add(blocks.length - 1);
  };

  const appendTextDeltaToBlocks = (
    msg: ChatMessage,
    msgIndex: number,
    delta: string,
    blockId?: string,
  ): void => {
    const { blocks, clonedIndices } = getMutableBlocks(msg, msgIndex);

    if (blockId) {
      let targetIdx = -1;
      for (let b = blocks.length - 1; b >= 0; b -= 1) {
        const block = blocks[b];
        if (block.type === 'text' && block.id === blockId) {
          targetIdx = b;
          break;
        }
      }
      if (targetIdx !== -1) {
        const target = blocks[targetIdx] as Extract<ChatMessageBlock, { type: 'text' }>;
        if (!clonedIndices.has(targetIdx)) {
          blocks[targetIdx] = { ...target };
          clonedIndices.add(targetIdx);
        }
        (blocks[targetIdx] as Extract<ChatMessageBlock, { type: 'text' }>).content += delta;
      } else {
        blocks.push({ id: blockId, type: 'text', content: delta });
        clonedIndices.add(blocks.length - 1);
      }
      msg.content = getFinalResponseText(msg);
      return;
    }

    const lastIdx = blocks.length - 1;
    const lastBlock = lastIdx >= 0 ? blocks[lastIdx] : undefined;
    if (lastBlock?.type === 'text') {
      if (!clonedIndices.has(lastIdx)) {
        blocks[lastIdx] = { ...lastBlock };
        clonedIndices.add(lastIdx);
      }
      (blocks[lastIdx] as Extract<ChatMessageBlock, { type: 'text' }>).content += delta;
    } else {
      blocks.push({
        id: nextUniqueBlockId(blocks, 'text'),
        type: 'text',
        content: delta,
      });
      clonedIndices.add(blocks.length - 1);
    }
    msg.content = getFinalResponseText(msg);
  };

  for (const event of events) {
    if (event.chatId !== thread.id) continue;

    if (event.type === 'run_started') {
      const list = messages ?? thread.messages;
      if (!list.some((m) => m.id === event.messageId)) {
        const mutableList = ensureMessages();
        clonedMessageIndices.add(mutableList.length);
        mutableList.push({
          id: event.messageId,
          role: 'assistant',
          content: '',
          createdAt: event.createdAt,
          status: 'streaming',
          steps: [],
          blocks: [],
        });
        mutated = true;
      }
      continue;
    }

    if (
      event.type !== 'step_updated' &&
      event.type !== 'token_delta' &&
      event.type !== 'thinking_delta' &&
      event.type !== 'run_completed' &&
      event.type !== 'run_cancelled' &&
      event.type !== 'run_failed'
    ) {
      continue;
    }

    const found = getMutableMessage(event.messageId);
    if (!found) continue;
    const { msg, index } = found;

    switch (event.type) {
      case 'step_updated': {
        const { steps, idToIdx } = getMutableSteps(msg, index);
        const existingIdx = idToIdx.get(event.step.id);
        if (existingIdx === undefined) {
          idToIdx.set(event.step.id, steps.length);
          steps.push(event.step);
        } else {
          steps[existingIdx] = event.step;
        }
        upsertStepInBlocks(msg, index, event.step);
        mutated = true;
        break;
      }
      case 'token_delta': {
        appendTextDeltaToBlocks(msg, index, event.delta, event.blockId);
        mutated = true;
        break;
      }
      case 'thinking_delta': {
        const { steps, idToIdx } = getMutableSteps(msg, index);
        const existingIdx = idToIdx.get(event.stepId);
        let step: ExecutionStep;
        if (existingIdx === undefined) {
          idToIdx.set(event.stepId, steps.length);
          step = {
            id: event.stepId,
            kind: 'thinking',
            label: 'Reasoning',
            detail: event.delta,
            status: 'running',
          };
          steps.push(step);
        } else {
          const prev = steps[existingIdx];
          step = { ...prev, detail: `${prev.detail ?? ''}${event.delta}` };
          steps[existingIdx] = step;
        }
        upsertStepInBlocks(msg, index, step);
        mutated = true;
        break;
      }
      case 'run_completed':
        msg.status = 'completed';
        mutated = true;
        break;
      case 'run_cancelled':
        msg.status = 'cancelled';
        mutated = true;
        break;
      case 'run_failed':
        msg.status = 'failed';
        msg.error = event.error;
        mutated = true;
        break;
    }
  }

  if (!mutated || !messages) {
    return thread;
  }

  return { ...thread, updatedAt: new Date().toISOString(), messages };
}

export function applyMessageEvent(thread: ChatThread, event: ChatStreamEvent): ChatThread {
  return applyMessageEvents(thread, [event]);
}
