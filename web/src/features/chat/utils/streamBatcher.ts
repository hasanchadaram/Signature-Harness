import type { ChatMessage, ChatStreamEvent, ChatThread, ExecutionStep } from '@/core/domain/chat';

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

/**
 * Applies a batch of message-scoped stream events in a single structural pass,
 * cloning each touched message and step array at most once while preserving
 * object identity for all untouched messages and steps.
 */
export function applyMessageEvents(thread: ChatThread, events: readonly ChatStreamEvent[]): ChatThread {
  if (events.length === 0) return thread;

  let messages: ChatMessage[] | null = null;
  const clonedMessageIndices = new Set<number>();
  const clonedStepIndicesByMessage = new Map<number, Map<string, number>>();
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
        mutated = true;
        break;
      }
      case 'token_delta': {
        msg.content += event.delta;
        mutated = true;
        break;
      }
      case 'thinking_delta': {
        const { steps, idToIdx } = getMutableSteps(msg, index);
        const existingIdx = idToIdx.get(event.stepId);
        if (existingIdx === undefined) {
          idToIdx.set(event.stepId, steps.length);
          steps.push({
            id: event.stepId,
            kind: 'thinking',
            label: 'Reasoning',
            detail: event.delta,
            status: 'running',
          });
        } else {
          const prev = steps[existingIdx];
          steps[existingIdx] = { ...prev, detail: `${prev.detail ?? ''}${event.delta}` };
        }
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
