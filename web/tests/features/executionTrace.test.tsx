import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import type { ExecutionStep } from '@/core/domain/chat';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { ContextMeter } from '@/features/chat/components/ContextMeter';
import { ExecutionTrace } from '@/features/chat/components/ExecutionTrace';
import { createDefaultToolTraceRegistry } from '@/features/chat/components/toolRenderers';
import { FakeChatAdapter } from '../fakes/fakeChatAdapter';
import { FakeModelsAdapter } from '../fakes/fakeModelsAdapter';
import { FakeVramAdapter } from '../fakes/fakeVramAdapter';

function renderWithServices(ui: React.ReactElement) {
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
  return render(<AppServicesProvider container={container}>{ui}</AppServicesProvider>);
}

describe('ExecutionTrace collapsed live preview & folding', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults collapsed while streaming, never auto-expands on activity or failure, and opens on Inspect', async () => {
    const user = userEvent.setup();
    const runningSteps: ExecutionStep[] = [
      { id: 't-1', kind: 'thinking', label: 'Reasoning', detail: 'Analyzing repo...', status: 'completed' },
      {
        id: 's-1',
        kind: 'tool_call',
        label: 'bash',
        toolName: 'bash',
        argsSummary: 'npm test',
        output: 'PASS line 1\nPASS line 2\n',
        status: 'running',
      },
      {
        id: 'e-1',
        kind: 'tool_call',
        label: 'edit',
        toolName: 'edit',
        argsSummary: 'src/app.ts',
        diff: '@@ -1 +1 @@\n-old line\n+new line',
        status: 'failed',
      },
    ];

    const view = renderWithServices(<ExecutionTrace steps={runningSteps} isStreaming />);

    const traceBtn = screen.getByRole('button', { name: /Agent Trace/i });
    expect(traceBtn).toHaveAttribute('aria-expanded', 'false');
    // Collapsed Option B preview surfaces tool + args, latest output line, and persistent failure count
    expect(screen.getByText('bash · npm test')).toBeInTheDocument();
    expect(screen.getByText('PASS line 2')).toBeInTheDocument();
    expect(screen.getByText('1 failed')).toBeInTheDocument();
    expect(screen.queryByText('Analyzing repo...')).not.toBeInTheDocument();
    expect(screen.queryByText('PASS line 1')).not.toBeInTheDocument();

    // Between steps (no running step, still streaming) shows recent step cue
    const betweenSteps: ExecutionStep[] = runningSteps.map((s) =>
      s.id === 's-1' ? { ...s, status: 'completed' } : s,
    );
    view.rerender(
      <AppServicesProvider
        container={{
          chatReader: new FakeChatAdapter([]),
          chatWriter: new FakeChatAdapter([]),
          chatStream: new FakeChatAdapter([]),
          modelCatalog: new FakeModelsAdapter(),
          modelLifecycle: new FakeModelsAdapter(),
          vramTelemetry: new FakeVramAdapter(),
          vramControl: new FakeVramAdapter(),
          registry: new FeatureModuleRegistry(),
          toolRenderers: createDefaultToolTraceRegistry(),
        }}
      >
        <ExecutionTrace steps={betweenSteps} isStreaming />
      </AppServicesProvider>,
    );
    expect(traceBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Last: edit · src/app.ts')).toBeInTheDocument();

    // Manual Inspect expands full step details and sticks after turn completion
    await user.click(traceBtn);
    expect(traceBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Show reasoning')).toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByText('-1')).toBeInTheDocument();
    expect(screen.queryByText('-old line')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show diff/i }));
    expect(screen.getByText('-old line')).toBeInTheDocument();

    view.rerender(
      <AppServicesProvider
        container={{
          chatReader: new FakeChatAdapter([]),
          chatWriter: new FakeChatAdapter([]),
          chatStream: new FakeChatAdapter([]),
          modelCatalog: new FakeModelsAdapter(),
          modelLifecycle: new FakeModelsAdapter(),
          vramTelemetry: new FakeVramAdapter(),
          vramControl: new FakeVramAdapter(),
          registry: new FeatureModuleRegistry(),
          toolRenderers: createDefaultToolTraceRegistry(),
        }}
      >
        <ExecutionTrace steps={betweenSteps} isStreaming={false} />
      </AppServicesProvider>,
    );
    expect(traceBtn).toHaveAttribute('aria-expanded', 'true');

    // Collapsing once settled hides the live preview sub-row
    await user.click(traceBtn);
    expect(traceBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/Last:/i)).not.toBeInTheDocument();
    expect(screen.getByText('1 failed')).toBeInTheDocument();
  });

  it('tracks latest parallel running step, reasoning tail, and elapsed timer without auto-expanding', () => {
    vi.useFakeTimers();
    const parallelSteps: ExecutionStep[] = [
      {
        id: 'g-1',
        kind: 'tool_call',
        label: 'grep',
        toolName: 'grep',
        argsSummary: 'foo in src/',
        status: 'running',
      },
      {
        id: 't-1',
        kind: 'thinking',
        label: 'Reasoning',
        detail: 'First line\nChecking ExecutionTrace preview state\n',
        status: 'running',
      },
    ];

    const view = renderWithServices(<ExecutionTrace steps={parallelSteps} isStreaming />);
    expect(screen.getByRole('button', { name: /Agent Trace/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Reasoning…')).toBeInTheDocument();
    expect(screen.getByText('Checking ExecutionTrace preview state')).toBeInTheDocument();
    expect(screen.getByText('+1 active')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(screen.getByText('2s')).toBeInTheDocument();

    // Switching to a new running step resets the elapsed timer
    const nextSteps: ExecutionStep[] = [
      ...parallelSteps.map((s) => ({ ...s, status: 'completed' as const })),
      {
        id: 'b-2',
        kind: 'tool_call',
        label: 'bash',
        toolName: 'bash',
        argsSummary: 'npm run typecheck',
        status: 'running',
      },
    ];
    view.rerender(
      <AppServicesProvider
        container={{
          chatReader: new FakeChatAdapter([]),
          chatWriter: new FakeChatAdapter([]),
          chatStream: new FakeChatAdapter([]),
          modelCatalog: new FakeModelsAdapter(),
          modelLifecycle: new FakeModelsAdapter(),
          vramTelemetry: new FakeVramAdapter(),
          vramControl: new FakeVramAdapter(),
          registry: new FeatureModuleRegistry(),
          toolRenderers: createDefaultToolTraceRegistry(),
        }}
      >
        <ExecutionTrace steps={nextSteps} isStreaming />
      </AppServicesProvider>,
    );

    expect(screen.getByText('bash · npm run typecheck')).toBeInTheDocument();
    expect(screen.queryByText('2s')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByText('1m 5s')).toBeInTheDocument();
  });

  it('folds earlier completed steps behind a one-click toggle while keeping running steps visible', async () => {
    const user = userEvent.setup();
    const manySteps: ExecutionStep[] = [
      { id: '1', kind: 'tool_call', label: 'read', toolName: 'read', argsSummary: 'a.ts', status: 'completed' },
      { id: '2', kind: 'tool_call', label: 'grep', toolName: 'grep', argsSummary: 'foo', status: 'running' },
      { id: '3', kind: 'tool_call', label: 'read', toolName: 'read', argsSummary: 'b.ts', status: 'failed' },
      { id: '4', kind: 'tool_call', label: 'read', toolName: 'read', argsSummary: 'c.ts', status: 'completed' },
      { id: '5', kind: 'tool_call', label: 'read', toolName: 'read', argsSummary: 'd.ts', status: 'completed' },
      { id: '6', kind: 'tool_call', label: 'read', toolName: 'read', argsSummary: 'e.ts', status: 'completed' },
      { id: '7', kind: 'tool_call', label: 'read', toolName: 'read', argsSummary: 'f.ts', status: 'completed' },
    ];

    renderWithServices(<ExecutionTrace steps={manySteps} defaultExpanded isStreaming />);

    // Step 2 (running) + last 4 steps (d.ts, e.ts, f.ts, c.ts) are visible; steps 1 & 3 are folded
    expect(screen.getByText('foo')).toBeInTheDocument();
    expect(screen.getByText('f.ts')).toBeInTheDocument();
    expect(screen.queryByText('a.ts')).not.toBeInTheDocument();

    const expandEarlierBtn = screen.getByRole('button', {
      name: /Show 2 earlier steps \(1 failed\)/i,
    });
    await user.click(expandEarlierBtn);
    expect(screen.getByText('a.ts')).toBeInTheDocument();
    expect(screen.getByText('b.ts')).toBeInTheDocument();
  });

  it('renders post-compaction ContextMeter when tokens are null and contextWindow is known', () => {
    render(<ContextMeter usage={{ tokens: null, contextWindow: 65536, percent: null }} />);
    const meter = screen.getByRole('meter', { name: /Context window usage/i });
    expect(meter).toHaveTextContent('— / 65.5k ctx');
    expect(meter).not.toHaveAttribute('aria-valuenow');
  });

  it('renders continuation indicator, suppresses auto-collapse when scrolled up, and isolates reasoning scroll', () => {
    const runningSteps: ExecutionStep[] = [
      { id: 't-1', kind: 'thinking', label: 'Reasoning', detail: 'Long reasoning...', status: 'running' },
    ];

    const view = renderWithServices(
      <ExecutionTrace
        steps={runningSteps}
        defaultExpanded
        isStreaming
        isContinuation
        suppressAutoCollapse
      />,
    );

    const traceBtn = screen.getByRole('button', { name: /Agent Trace/i });
    expect(traceBtn).toHaveTextContent(/continued/i);
    expect(screen.getByText('Long reasoning...')).toHaveClass('overscroll-contain');

    const completedSteps: ExecutionStep[] = [{ ...runningSteps[0], status: 'completed' }];
    view.rerender(
      <AppServicesProvider
        container={{
          chatReader: new FakeChatAdapter([]),
          chatWriter: new FakeChatAdapter([]),
          chatStream: new FakeChatAdapter([]),
          modelCatalog: new FakeModelsAdapter(),
          modelLifecycle: new FakeModelsAdapter(),
          vramTelemetry: new FakeVramAdapter(),
          vramControl: new FakeVramAdapter(),
          registry: new FeatureModuleRegistry(),
          toolRenderers: createDefaultToolTraceRegistry(),
        }}
      >
        <ExecutionTrace
          steps={completedSteps}
          defaultExpanded={false}
          isStreaming={false}
          isContinuation
          suppressAutoCollapse
        />
      </AppServicesProvider>,
    );

    expect(screen.getByRole('button', { name: /Agent Trace/i })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Long reasoning...')).toBeInTheDocument();
  });
});
