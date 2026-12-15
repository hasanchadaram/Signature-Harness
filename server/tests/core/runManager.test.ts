import { describe, expect, it, vi } from 'vitest';
import { ConflictError, NotFoundError } from '../../src/core/errors.js';
import { RunManager } from '../../src/core/runs/runManager.js';

describe('RunManager', () => {
  it('manages startRun/finishRun lifecycle, BusyGuard state, and user conflict per chat', () => {
    const manager = new RunManager();
    expect(manager.hasActiveRuns()).toBe(false);
    expect(manager.busyReason()).toBeNull();
    expect(manager.isChatBusy('chat-1')).toBe(false);

    const run = manager.startRun({
      chatId: 'chat-1',
      messageId: 'msg-1',
      trigger: 'user',
      onAbort: () => {},
    });

    expect(run.status).toBe('running');
    expect(manager.hasActiveRuns()).toBe(true);
    expect(manager.busyReason()).toMatch(/active/i);
    expect(manager.isChatBusy('chat-1')).toBe(true);
    expect(manager.getActiveRunForChat('chat-1')?.runId).toBe(run.runId);
    expect(manager.listActiveRuns()).toHaveLength(1);

    expect(() =>
      manager.startRun({
        chatId: 'chat-1',
        messageId: 'msg-2',
        trigger: 'user',
        onAbort: () => {},
      }),
    ).toThrow(ConflictError);

    manager.finishRun(run.runId, 'completed');
    expect(manager.hasActiveRuns()).toBe(false);
    expect(manager.busyReason()).toBeNull();
    expect(manager.isChatBusy('chat-1')).toBe(false);
    expect(manager.getActiveRunForChat('chat-1')).toBeUndefined();
  });

  it('caps recorded replay events cleanly via maxReplayEvents', () => {
    const manager = new RunManager({ maxReplayEvents: 3 });
    const run = manager.startRun({
      chatId: 'chat-1',
      messageId: 'msg-1',
      onAbort: () => {},
    });

    for (let i = 1; i <= 5; i += 1) {
      manager.recordEvent(run.runId, {
        type: 'text_delta',
        chatId: 'chat-1',
        messageId: 'msg-1',
        delta: `chunk-${i}`,
      });
    }

    const replay = manager.getReplayEvents(run.runId);
    expect(replay).toHaveLength(3);
    expect(replay.map((e) => (e.type === 'text_delta' ? e.delta : null))).toEqual([
      'chunk-3',
      'chunk-4',
      'chunk-5',
    ]);
  });

  it('tracks waiting_for_input pending prompts and resolves or rejects invalid resolutions', async () => {
    const manager = new RunManager();

    expect(() =>
      manager.resolvePendingPrompt('chat-missing', { promptId: 'p-1', confirmed: true }),
    ).toThrow(ConflictError);

    const run = manager.startRun({
      chatId: 'chat-1',
      messageId: 'msg-1',
      onAbort: () => {},
    });

    const responsePromise = new Promise<{ promptId: string; confirmed?: boolean }>((resolve) => {
      manager.registerPendingPrompt(
        run.runId,
        { id: 'p-1', chatId: 'chat-1', method: 'confirm', title: 'Apply?' },
        resolve,
      );
    });

    expect(manager.getActiveRunForChat('chat-1')?.status).toBe('waiting_for_input');
    expect(manager.getActiveRunForChat('chat-1')?.pendingPromptIds.has('p-1')).toBe(true);

    expect(() =>
      manager.resolvePendingPrompt('chat-1', { promptId: 'p-unknown', confirmed: true }),
    ).toThrow(NotFoundError);

    const resolvedRunId = manager.resolvePendingPrompt('chat-1', {
      promptId: 'p-1',
      confirmed: true,
    });
    expect(resolvedRunId).toBe(run.runId);
    expect(await responsePromise).toEqual({ promptId: 'p-1', confirmed: true });
    expect(manager.getActiveRunForChat('chat-1')?.status).toBe('running');
  });

  it('cascades cancellation from parent run to child runs and cancels pending prompts', async () => {
    const manager = new RunManager();
    const order: string[] = [];

    const parent = manager.startRun({
      chatId: 'chat-1',
      messageId: 'msg-parent',
      trigger: 'user',
      onAbort: async () => {
        order.push('parent');
      },
    });
    const child = manager.startRun({
      chatId: 'chat-1',
      parentRunId: parent.runId,
      messageId: 'msg-child',
      trigger: 'subagent',
      onAbort: async () => {
        order.push('child');
      },
    });

    const promptWait = new Promise<{ promptId: string; cancelled?: boolean }>((resolve) => {
      manager.registerPendingPrompt(
        child.runId,
        { id: 'child-p', chatId: 'chat-1', method: 'confirm', title: 'Subagent confirm' },
        resolve,
      );
    });

    await manager.cancelRun(parent.runId);
    expect(await promptWait).toEqual({ promptId: 'child-p', cancelled: true });
    expect(order).toEqual(['child', 'parent']);

    const secondAbort = vi.fn();
    manager.startRun({ chatId: 'chat-2', messageId: 'msg-2', onAbort: secondAbort });
    await manager.cancelAll();
    expect(secondAbort).toHaveBeenCalledTimes(1);
  });
});
