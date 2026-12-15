import { describe, expect, it, vi } from 'vitest';
import type { ChatThread } from '@/core/domain/chat';
import { applyMessageEvents, createFrameEventCoalescer } from '@/features/chat/utils/streamBatcher';

const BASE_THREAD: ChatThread = {
  id: 'chat-1',
  title: 'Test Thread',
  workspacePath: 'C:/AI/Signature-Harness-1.0.0',
  thinkingLevel: 'low',
  createdAt: '2026-12-13T00:00:00Z',
  updatedAt: '2026-12-13T00:00:00Z',
  messages: [
    {
      id: 'm-user',
      role: 'user',
      content: 'Run tools',
      createdAt: '2026-12-13T00:00:00Z',
    },
    {
      id: 'm-asst',
      role: 'assistant',
      content: '',
      createdAt: '2026-12-13T00:00:01Z',
      status: 'streaming',
      steps: [
        {
          id: 'step-1',
          kind: 'tool_call',
          label: 'read',
          toolName: 'read',
          status: 'completed',
        },
      ],
    },
  ],
};

describe('streamBatcher', () => {
  it('coalesces delta events to one flush per frame and flushes immediately on terminal/ui events', () => {
    let scheduledCb: (() => void) | null = null;
    const cancelSpy = vi.fn(() => {
      scheduledCb = null;
    });
    const flushes: string[][] = [];

    const coalescer = createFrameEventCoalescer(
      (events) => flushes.push(events.map((e) => e.type)),
      {
        scheduleFrame: (cb) => {
          scheduledCb = cb;
          return 42;
        },
        cancelFrame: cancelSpy,
      },
    );

    coalescer.enqueue({ type: 'token_delta', chatId: 'chat-1', messageId: 'm-asst', delta: 'Hello ' });
    coalescer.enqueue({ type: 'token_delta', chatId: 'chat-1', messageId: 'm-asst', delta: 'world' });
    coalescer.enqueue({
      type: 'step_updated',
      chatId: 'chat-1',
      messageId: 'm-asst',
      step: { id: 'tc-1', kind: 'tool_call', label: 'bash', toolName: 'bash', status: 'running' },
    });

    expect(flushes).toEqual([]);
    expect(scheduledCb).not.toBeNull();

    scheduledCb!();
    expect(flushes).toEqual([['token_delta', 'token_delta', 'step_updated']]);

    coalescer.enqueue({ type: 'token_delta', chatId: 'chat-1', messageId: 'm-asst', delta: '!' });
    coalescer.enqueue({ type: 'run_completed', chatId: 'chat-1', messageId: 'm-asst' });
    expect(cancelSpy).toHaveBeenCalledWith(42);
    expect(flushes).toEqual([
      ['token_delta', 'token_delta', 'step_updated'],
      ['token_delta', 'run_completed'],
    ]);

    coalescer.enqueue({ type: 'token_delta', chatId: 'chat-1', messageId: 'm-asst', delta: 'dropped' });
    coalescer.clear();
    coalescer.flush();
    expect(flushes).toHaveLength(2);
  });

  it('applies batched events in a single pass while preserving untouched message and step references', () => {
    const next = applyMessageEvents(BASE_THREAD, [
      { type: 'token_delta', chatId: 'chat-1', messageId: 'm-asst', delta: 'First ' },
      { type: 'token_delta', chatId: 'chat-1', messageId: 'm-asst', delta: 'Second' },
      {
        type: 'thinking_delta',
        chatId: 'chat-1',
        messageId: 'm-asst',
        stepId: 'think-1',
        delta: 'Part A ',
      },
      {
        type: 'thinking_delta',
        chatId: 'chat-1',
        messageId: 'm-asst',
        stepId: 'think-1',
        delta: 'Part B',
      },
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-asst',
        step: { id: 'tc-2', kind: 'tool_call', label: 'edit', toolName: 'edit', status: 'running' },
      },
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-asst',
        step: { id: 'tc-2', kind: 'tool_call', label: 'edit', toolName: 'edit', status: 'completed' },
      },
      { type: 'run_completed', chatId: 'chat-1', messageId: 'm-asst' },
    ]);

    expect(next.messages[0]).toBe(BASE_THREAD.messages[0]);
    expect(next.messages[1].steps?.[0]).toBe(BASE_THREAD.messages[1].steps?.[0]);
    expect(next.messages[1].content).toBe('First Second');
    expect(next.messages[1].status).toBe('completed');
    expect(next.messages[1].steps?.map((s) => s.id)).toEqual(['step-1', 'think-1', 'tc-2']);
    expect(next.messages[1].steps?.[1].detail).toBe('Part A Part B');
    expect(next.messages[1].steps?.[2].status).toBe('completed');

    // No-op batch returns exact thread identity
    const noop = applyMessageEvents(next, [
      { type: 'status_updated', chatId: 'chat-1', key: 'tok-speed', text: '50 tok/s' },
    ]);
    expect(noop).toBe(next);
  });

  it('interleaves trace and text blocks chronologically, updates parallel tool steps in place, and preserves untouched block references', () => {
    const started = applyMessageEvents(
      { ...BASE_THREAD, messages: [BASE_THREAD.messages[0]] },
      [{ type: 'run_started', chatId: 'chat-1', messageId: 'm-loop', createdAt: '2026-12-13T00:00:02Z' }],
    );

    const cycle1 = applyMessageEvents(started, [
      {
        type: 'thinking_delta',
        chatId: 'chat-1',
        messageId: 'm-loop',
        stepId: 'think-1',
        delta: 'Checking a.ts',
      },
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-loop',
        step: { id: 'think-1', kind: 'thinking', label: 'Reasoning', detail: 'Checking a.ts', status: 'completed' },
      },
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-loop',
        step: { id: 'tc-1', kind: 'tool_call', label: 'read', toolName: 'read', status: 'running' },
      },
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-loop',
        step: { id: 'tc-2', kind: 'tool_call', label: 'grep', toolName: 'grep', status: 'running' },
      },
      // Parallel completion out of start order: tc-2 finishes before tc-1
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-loop',
        step: { id: 'tc-2', kind: 'tool_call', label: 'grep', toolName: 'grep', status: 'completed' },
      },
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-loop',
        step: { id: 'tc-1', kind: 'tool_call', label: 'read', toolName: 'read', status: 'completed' },
      },
      {
        type: 'token_delta',
        chatId: 'chat-1',
        messageId: 'm-loop',
        blockId: 'text-1',
        delta: 'Intermediate findings.',
      },
    ]);

    const cycle1Msg = cycle1.messages[1];
    expect(cycle1Msg.blocks?.map((b) => b.type)).toEqual(['trace', 'text']);
    expect(cycle1Msg.blocks?.[0].type === 'trace' && cycle1Msg.blocks[0].steps.map((s) => s.id)).toEqual([
      'think-1',
      'tc-1',
      'tc-2',
    ]);
    expect(cycle1Msg.content).toBe('Intermediate findings.');

    const cycle2 = applyMessageEvents(cycle1, [
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'm-loop',
        step: { id: 'tc-3', kind: 'tool_call', label: 'edit', toolName: 'edit', status: 'completed' },
      },
      {
        type: 'token_delta',
        chatId: 'chat-1',
        messageId: 'm-loop',
        blockId: 'text-2',
        delta: 'Final answer.',
      },
      { type: 'run_completed', chatId: 'chat-1', messageId: 'm-loop' },
    ]);

    const cycle2Msg = cycle2.messages[1];
    expect(cycle2Msg.blocks?.map((b) => b.type)).toEqual(['trace', 'text', 'trace', 'text']);
    // Earlier untouched blocks keep object reference identity
    expect(cycle2Msg.blocks?.[0]).toBe(cycle1Msg.blocks?.[0]);
    expect(cycle2Msg.blocks?.[1]).toBe(cycle1Msg.blocks?.[1]);
    expect(cycle2Msg.content).toBe('Final answer.');
    expect(cycle2Msg.status).toBe('completed');
  });
});
