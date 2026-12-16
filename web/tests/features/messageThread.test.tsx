import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import type { ChatMessage } from '@/core/domain/chat';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { MessageThread } from '@/features/chat/components/MessageThread';
import { createDefaultToolTraceRegistry } from '@/features/chat/components/toolRenderers';
import { FakeChatAdapter } from '../fakes/fakeChatAdapter';
import { FakeModelsAdapter } from '../fakes/fakeModelsAdapter';
import { FakeVramAdapter } from '../fakes/fakeVramAdapter';

function renderThread(messages: ChatMessage[]) {
  const chatAdapter = new FakeChatAdapter([]);
  const modelsAdapter = new FakeModelsAdapter();
  const vramAdapter = new FakeVramAdapter();
  const container: AppContainer = {
    chatReader: chatAdapter,
    chatWriter: chatAdapter,
    chatStream: chatAdapter,
    modelCatalog: modelsAdapter,
    modelLifecycle: modelsAdapter,
    vramTelemetry: vramAdapter,
    vramControl: vramAdapter,
    registry: new FeatureModuleRegistry(),
    toolRenderers: createDefaultToolTraceRegistry(),
  };
  return render(
    <AppServicesProvider container={container}>
      <MessageThread messages={messages} />
    </AppServicesProvider>,
  );
}

describe('MessageThread interleaved blocks', () => {
  it('renders trace -> text -> continuation trace -> final text in DOM order and copies only the final response', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    const messages: ChatMessage[] = [
      {
        id: 'm-1',
        role: 'assistant',
        status: 'completed',
        content: 'All done with the refactor.',
        createdAt: '2026-12-15T10:00:00Z',
        blocks: [
          {
            id: 'trace-1',
            type: 'trace',
            steps: [
              { id: 'tc-1', kind: 'tool_call', label: 'read', toolName: 'read', status: 'completed' },
            ],
          },
          {
            id: 'text-1',
            type: 'text',
            content: 'Checked the first file.',
          },
          {
            id: 'trace-2',
            type: 'trace',
            steps: [
              { id: 'tc-2', kind: 'tool_call', label: 'edit', toolName: 'edit', status: 'completed' },
            ],
          },
          {
            id: 'text-2',
            type: 'text',
            content: 'All done with the refactor.',
          },
        ],
      },
    ];

    renderThread(messages);

    const traceButtons = screen.getAllByRole('button', { name: /Agent Trace/i });
    expect(traceButtons).toHaveLength(2);
    expect(traceButtons[0]).not.toHaveTextContent(/continued/i);
    expect(traceButtons[1]).toHaveTextContent(/continued/i);

    const firstProse = screen.getByText('Checked the first file.');
    const finalProse = screen.getByText('All done with the refactor.');

    expect(
      traceButtons[0].compareDocumentPosition(firstProse) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      firstProse.compareDocumentPosition(traceButtons[1]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      traceButtons[1].compareDocumentPosition(finalProse) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Copy message/i }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith('All done with the refactor.');
  });

  it('renders legacy messages without blocks by placing steps trace above content', () => {
    const legacyMessages: ChatMessage[] = [
      {
        id: 'm-legacy',
        role: 'assistant',
        status: 'completed',
        content: 'Legacy response body.',
        createdAt: '2026-12-15T10:00:00Z',
        steps: [
          { id: 's-1', kind: 'tool_call', label: 'bash', toolName: 'bash', status: 'completed' },
        ],
      },
    ];

    renderThread(legacyMessages);

    const traceBtn = screen.getByRole('button', { name: /Agent Trace/i });
    const body = screen.getByText('Legacy response body.');
    expect(
      traceBtn.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps streaming trace blocks collapsed by default while displaying live tool summary and failures', () => {
    const streamingMessages: ChatMessage[] = [
      {
        id: 'm-stream',
        role: 'assistant',
        status: 'streaming',
        content: '',
        createdAt: '2026-12-15T10:01:00Z',
        blocks: [
          {
            id: 'trace-live',
            type: 'trace',
            steps: [
              {
                id: 'tc-fail',
                kind: 'tool_call',
                label: 'bash',
                toolName: 'bash',
                argsSummary: 'npm test',
                status: 'failed',
              },
              {
                id: 'tc-live',
                kind: 'tool_call',
                label: 'read',
                toolName: 'read',
                argsSummary: 'src/ExecutionTrace.tsx',
                status: 'running',
              },
            ],
          },
        ],
      },
    ];

    renderThread(streamingMessages);

    const traceBtn = screen.getByRole('button', { name: /Agent Trace/i });
    expect(traceBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('read · src/ExecutionTrace.tsx')).toBeInTheDocument();
    expect(screen.getByText('1 failed')).toBeInTheDocument();
  });
});
