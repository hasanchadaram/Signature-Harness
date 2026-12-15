import type { AgentSessionEvent } from '@signature-harness/engine';
import { describe, expect, it } from 'vitest';
import {
  calculateContextTokens,
  EngineTurnEventMapper,
  MAX_FINAL_STEP_DIFF_CHARS,
  MAX_FINAL_STEP_OUTPUT_CHARS,
  MAX_STREAM_STEP_OUTPUT_CHARS,
} from '../../../src/adapters/engine/eventMapper.js';

function makeAssistantMessage(overrides: Record<string, unknown> = {}) {
  return {
    role: 'assistant' as const,
    content: [{ type: 'text' as const, text: '' }],
    api: 'openai-completions' as const,
    provider: 'signature-local',
    model: 'local',
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop' as const,
    timestamp: 1_000,
    ...overrides,
  };
}

describe('EngineTurnEventMapper', () => {
  it('maps thinking, text deltas, tool calls with diffs, retries, queues, and agent_settled', () => {
    const mapper = new EngineTurnEventMapper('chat-1', 'msg-1');
    const partial = makeAssistantMessage();

    expect(
      mapper.mapEvent({
        type: 'message_update',
        message: partial,
        assistantMessageEvent: { type: 'thinking_start', contentIndex: 0, partial },
      } as AgentSessionEvent),
    ).toMatchObject([{ type: 'step_updated', step: { kind: 'thinking', status: 'running' } }]);

    const thinkingDeltas = mapper.mapEvent({
      type: 'message_update',
      message: partial,
      assistantMessageEvent: {
        type: 'thinking_delta',
        contentIndex: 0,
        delta: 'Checking files...',
        partial,
      },
    } as AgentSessionEvent);
    expect(thinkingDeltas[0]).toMatchObject({
      type: 'thinking_delta',
      delta: 'Checking files...',
    });

    mapper.mapEvent({
      type: 'message_update',
      message: partial,
      assistantMessageEvent: {
        type: 'thinking_end',
        contentIndex: 0,
        content: 'Checking files...',
        partial,
      },
    } as AgentSessionEvent);

    const startEvents = mapper.mapEvent({
      type: 'tool_execution_start',
      toolCallId: 'tc-1',
      toolName: 'edit',
      args: { path: 'src/app.ts' },
    } as AgentSessionEvent);
    expect(startEvents[0]).toMatchObject({
      type: 'step_updated',
      step: {
        id: 'tc-1',
        kind: 'tool_call',
        toolName: 'edit',
        argsSummary: 'src/app.ts',
        status: 'running',
      },
    });

    const endEvents = mapper.mapEvent({
      type: 'tool_execution_end',
      toolCallId: 'tc-1',
      toolName: 'edit',
      isError: false,
      result: {
        content: [{ type: 'text', text: 'Edited src/app.ts' }],
        details: { diff: '@@ -1 +1 @@\n-old\n+new' },
      },
    } as AgentSessionEvent);
    expect(endEvents[0]).toMatchObject({
      type: 'step_updated',
      step: { id: 'tc-1', status: 'completed', diff: '@@ -1 +1 @@\n-old\n+new' },
    });

    const retryStart = mapper.mapEvent({
      type: 'auto_retry_start',
      attempt: 1,
      maxAttempts: 3,
      delayMs: 500,
      errorMessage: 'Transient error',
    } as AgentSessionEvent);
    expect(retryStart[0]).toMatchObject({
      type: 'step_updated',
      step: { id: 'retry-1', kind: 'retry', label: 'Retry attempt 1/3', status: 'running' },
    });

    const retryEnd = mapper.mapEvent({
      type: 'auto_retry_end',
      attempt: 1,
      success: true,
    } as AgentSessionEvent);
    expect(retryEnd[0]).toMatchObject({
      type: 'step_updated',
      step: { id: 'retry-1', kind: 'retry', status: 'completed' },
    });

    expect(
      mapper.mapEvent({
        type: 'queue_update',
        steering: ['check lint'],
        followUp: ['summarize'],
      } as AgentSessionEvent),
    ).toEqual([
      {
        type: 'queue_updated',
        chatId: 'chat-1',
        queue: { steering: ['check lint'], followUp: ['summarize'] },
      },
    ]);

    mapper.mapEvent({
      type: 'message_update',
      message: partial,
      assistantMessageEvent: {
        type: 'text_delta',
        contentIndex: 0,
        delta: 'Updated app.ts.',
        partial,
      },
    } as AgentSessionEvent);
    mapper.mapEvent({ type: 'agent_settled', aborted: false } as AgentSessionEvent);

    expect(mapper.text).toBe('Updated app.ts.');
    expect(mapper.isSettled).toBe(true);
    expect(mapper.wasAborted).toBe(false);
    expect(mapper.steps).toHaveLength(3);
  });

  it('tracks context tokens accurately (including cacheRead), resets on compaction, and captures errors', () => {
    expect(calculateContextTokens({ input: 4000, output: 120, cacheRead: 8000, cacheWrite: 0 })).toBe(
      12120,
    );
    expect(
      calculateContextTokens({ input: 100, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 120 }),
    ).toBe(120);
    expect(
      calculateContextTokens({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 }),
    ).toBeNull();

    const mapper = new EngineTurnEventMapper('chat-1', 'msg-1', { contextWindow: 65536 });
    expect(mapper.contextTokens).toBeNull();

    expect(
      mapper.mapEvent({
        type: 'message_end',
        message: { role: 'user', content: 'Fix bug', timestamp: 1_000 },
      } as AgentSessionEvent),
    ).toEqual([]);
    expect(mapper.contextTokens).toBeNull();

    expect(
      mapper.mapEvent({
        type: 'message_end',
        message: {
          role: 'toolResult',
          toolCallId: 'tc-1',
          toolName: 'bash',
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
          timestamp: 1_000,
        },
      } as AgentSessionEvent),
    ).toEqual([]);

    const emitted = mapper.mapEvent({
      type: 'message_end',
      message: makeAssistantMessage({
        content: [{ type: 'text', text: 'Done.' }],
        usage: {
          input: 4000,
          output: 120,
          cacheRead: 8000,
          cacheWrite: 0,
          totalTokens: 12120,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      }),
    } as AgentSessionEvent);
    expect(mapper.contextTokens).toBe(12120);
    expect(emitted).toEqual([
      {
        type: 'context_updated',
        chatId: 'chat-1',
        usage: { tokens: 12120, contextWindow: 65536, percent: 18.5 },
      },
    ]);

    // Ignores aborted assistant messages and missing usage
    expect(
      mapper.mapEvent({
        type: 'message_end',
        message: makeAssistantMessage({
          stopReason: 'aborted',
          usage: {
            input: 500,
            output: 10,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 510,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
        }),
      } as AgentSessionEvent),
    ).toEqual([]);
    expect(mapper.contextTokens).toBe(12120);

    // Compaction resets live context tokens and preserves contextWindow
    mapper.mapEvent({ type: 'compaction_start', reason: 'threshold' } as AgentSessionEvent);
    const compactionEvents = mapper.mapEvent({
      type: 'compaction_end',
      reason: 'threshold',
      result: undefined,
      aborted: false,
      willRetry: false,
    } as AgentSessionEvent);
    expect(mapper.contextTokens).toBeNull();
    expect(compactionEvents).toEqual([
      {
        type: 'step_updated',
        chatId: 'chat-1',
        messageId: 'msg-1',
        step: {
          id: 'compaction-active',
          kind: 'compaction',
          label: 'Context compacted',
          detail: 'Reason: threshold',
          status: 'completed',
        },
      },
      {
        type: 'context_updated',
        chatId: 'chat-1',
        usage: { tokens: null, contextWindow: 65536, percent: null },
      },
    ]);

    mapper.mapEvent({
      type: 'message_update',
      message: makeAssistantMessage(),
      assistantMessageEvent: {
        type: 'error',
        reason: 'error',
        error: makeAssistantMessage({ stopReason: 'error', errorMessage: 'Upstream boom' }),
      },
    } as AgentSessionEvent);
    expect(mapper.error).toBe('Upstream boom');
  });

  it('throttles tool_execution_update emissions and caps streamed/final outputs and diffs', () => {
    let clock = 1_000;
    const mapper = new EngineTurnEventMapper('chat-1', 'msg-1', {
      toolUpdateThrottleMs: 100,
      now: () => clock,
    });

    mapper.mapEvent({
      type: 'tool_execution_start',
      toolCallId: 'tc-big',
      toolName: 'bash',
      args: { command: 'npm test' },
    } as AgentSessionEvent);

    clock = 1_010;
    const hugeStream = 'x'.repeat(MAX_STREAM_STEP_OUTPUT_CHARS + 500);
    const u1 = mapper.mapEvent({
      type: 'tool_execution_update',
      toolCallId: 'tc-big',
      toolName: 'bash',
      args: { command: 'npm test' },
      partialResult: { content: [{ type: 'text', text: hugeStream }], details: {} },
    } as AgentSessionEvent);
    expect(u1).toHaveLength(1);
    expect(u1[0].type === 'step_updated' && u1[0].step.output).toContain(
      'truncated 500 earlier chars',
    );

    clock = 1_050;
    const u2 = mapper.mapEvent({
      type: 'tool_execution_update',
      toolCallId: 'tc-big',
      toolName: 'bash',
      args: { command: 'npm test' },
      partialResult: { content: [{ type: 'text', text: `${hugeStream}more` }], details: {} },
    } as AgentSessionEvent);
    expect(u2).toEqual([]);

    clock = 1_120;
    const u3 = mapper.mapEvent({
      type: 'tool_execution_update',
      toolCallId: 'tc-big',
      toolName: 'bash',
      args: { command: 'npm test' },
      partialResult: { content: [{ type: 'text', text: `${hugeStream}more-2` }], details: {} },
    } as AgentSessionEvent);
    expect(u3).toHaveLength(1);

    clock = 1_130;
    const hugeFinal =
      'A'.repeat(100) + 'B'.repeat(MAX_FINAL_STEP_OUTPUT_CHARS + 1_000) + 'Z'.repeat(100);
    const hugeDiff = 'D'.repeat(MAX_FINAL_STEP_DIFF_CHARS + 250);
    const end = mapper.mapEvent({
      type: 'tool_execution_end',
      toolCallId: 'tc-big',
      toolName: 'bash',
      isError: false,
      result: {
        content: [{ type: 'text', text: hugeFinal }],
        details: { diff: hugeDiff },
      },
    } as AgentSessionEvent);
    expect(end).toHaveLength(1);
    const step = end[0].type === 'step_updated' ? end[0].step : null;
    expect(step?.durationMs).toBe(130);
    expect(step?.output).toContain('AAA');
    expect(step?.output).toContain('ZZZ');
    expect(step?.output).toContain('truncated 1200 chars');
    expect(step?.diff).toContain('truncated 250 more chars');
  });
});
