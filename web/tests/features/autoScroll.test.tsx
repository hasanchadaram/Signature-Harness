import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import type { ChatThread } from '@/core/domain/chat';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { ChatWorkspace } from '@/features/chat/components/ChatWorkspace';
import { useAutoScroll } from '@/features/chat/hooks/useAutoScroll';
import { createDefaultToolTraceRegistry } from '@/features/chat/components/toolRenderers';
import { FakeChatAdapter } from '../fakes/fakeChatAdapter';
import { FakeModelsAdapter } from '../fakes/fakeModelsAdapter';
import { FakeVramAdapter } from '../fakes/fakeVramAdapter';

function mockScrollMetrics(
  el: HTMLElement,
  initial: { scrollHeight: number; clientHeight: number; scrollTop: number },
) {
  const state = { ...initial };
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    get: () => state.scrollHeight,
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => state.clientHeight,
  });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => state.scrollTop,
    set: (next: number) => {
      const maxTop = Math.max(0, state.scrollHeight - state.clientHeight);
      state.scrollTop = Math.max(0, Math.min(next, maxTop));
    },
  });
  return state;
}

function AutoScrollHarness({ token }: { token: string }) {
  const {
    scrollRef,
    isPinned,
    scrollToBottom,
    onScroll,
    onWheel,
    onTouchStart,
    onTouchMove,
  } = useAutoScroll({
    resetKey: 'chat-1',
    followDeps: [token],
  });

  return (
    <div>
      <div
        data-testid="scroll-container"
        ref={scrollRef}
        onScroll={onScroll}
        onWheel={onWheel}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
      >
        <div data-testid="inner-scrollable" style={{ overflowY: 'auto' }}>
          Inner content
        </div>
        <div>{token}</div>
      </div>
      <div data-testid="pinned-state">{String(isPinned)}</div>
      {!isPinned && (
        <button type="button" onClick={scrollToBottom}>
          Jump to bottom
        </button>
      )}
    </div>
  );
}

describe('useAutoScroll + Jump to bottom', () => {
  let rafQueue: FrameRequestCallback[] = [];
  let rafId = 0;

  beforeEach(() => {
    rafQueue = [];
    rafId = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      rafId += 1;
      return rafId;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const flushRafs = () => {
    act(() => {
      const pending = [...rafQueue];
      rafQueue = [];
      for (const cb of pending) cb(performance.now());
    });
  };

  it('unpins immediately on small upward scroll (< 80px), ignores inner scrollable wheel, and re-pins near bottom or on Jump to bottom', async () => {
    const user = userEvent.setup();
    const view = render(<AutoScrollHarness token="step-1" />);
    const container = screen.getByTestId('scroll-container');
    const inner = screen.getByTestId('inner-scrollable');

    const metrics = mockScrollMetrics(container, {
      scrollHeight: 1000,
      clientHeight: 400,
      scrollTop: 600,
    });
    mockScrollMetrics(inner, {
      scrollHeight: 300,
      clientHeight: 100,
      scrollTop: 50,
    });

    flushRafs();
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('true');

    // Wheel up inside an inner scrollable element with scrollTop > 0 must NOT unpin outer thread
    fireEvent.wheel(inner, { deltaY: -40 });
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('true');

    // Small upward scroll of only 20px (well below old 80px threshold) unpins immediately
    metrics.scrollTop = 580;
    fireEvent.scroll(container);
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('false');
    expect(screen.getByRole('button', { name: /Jump to bottom/i })).toBeInTheDocument();

    // Streaming continues and grows scrollHeight -> scrollTop stays at user's 580px position
    metrics.scrollHeight = 1400;
    view.rerender(<AutoScrollHarness token="step-2" />);
    flushRafs();
    expect(container.scrollTop).toBe(580);
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('false');

    // Scrolling back down within <= 24px of bottom re-pins
    metrics.scrollTop = 980; // distanceFromBottom = 1400 - 980 - 400 = 20px
    fireEvent.scroll(container);
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('true');
    expect(screen.queryByRole('button', { name: /Jump to bottom/i })).not.toBeInTheDocument();

    // Wheel up on outer container unpins immediately
    fireEvent.wheel(container, { deltaY: -10 });
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('false');

    // Clicking "Jump to bottom" snaps to bottom and re-pins
    metrics.scrollHeight = 1600;
    await user.click(screen.getByRole('button', { name: /Jump to bottom/i }));
    flushRafs();
    expect(container.scrollTop).toBe(1200);
    expect(screen.getByTestId('pinned-state')).toHaveTextContent('true');
  });

  it('surfaces Jump to bottom inside ChatWorkspace when scrolled up', async () => {
    const seed: ChatThread = {
      id: 'chat-1',
      title: 'Scroll Thread',
      workspacePath: 'C:/AI/Signature-Harness',
      thinkingLevel: 'low',
      createdAt: '2026-12-15T10:00:00Z',
      updatedAt: '2026-12-15T10:00:00Z',
      messages: [
        { id: 'm1', role: 'user', content: 'Hi', createdAt: '2026-12-15T10:00:00Z' },
        {
          id: 'm2',
          role: 'assistant',
          content: 'Long streaming reply',
          status: 'streaming',
          createdAt: '2026-12-15T10:00:01Z',
        },
      ],
    };

    const chatAdapter = new FakeChatAdapter([seed]);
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

    render(
      <AppServicesProvider container={container}>
        <ChatWorkspace activeRoute="/chat/chat-1" onNavigate={() => {}} />
      </AppServicesProvider>,
    );

    const threadText = await screen.findByText('Long streaming reply');
    const scrollEl = threadText.closest('.overflow-y-auto') as HTMLElement;
    expect(scrollEl).toBeTruthy();

    const metrics = mockScrollMetrics(scrollEl, {
      scrollHeight: 1200,
      clientHeight: 500,
      scrollTop: 700,
    });
    flushRafs();

    metrics.scrollTop = 675;
    fireEvent.scroll(scrollEl);
    expect(screen.getByRole('button', { name: /Jump to bottom/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Jump to bottom/i }));
    flushRafs();
    expect(scrollEl.scrollTop).toBe(700);
    expect(screen.queryByRole('button', { name: /Jump to bottom/i })).not.toBeInTheDocument();
  });
});
