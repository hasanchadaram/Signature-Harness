import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import type { ChatThread } from '@/core/domain/chat';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { chatFeatureModule } from '@/features/chat';
import { createDefaultToolTraceRegistry } from '@/features/chat/components/toolRenderers';
import { WorkbenchShell } from '@/shell/WorkbenchShell';
import { FakeChatAdapter } from '../fakes/fakeChatAdapter';
import { FakeModelsAdapter } from '../fakes/fakeModelsAdapter';
import { FakeVramAdapter } from '../fakes/fakeVramAdapter';

const SEED_THREADS: ChatThread[] = [
  {
    id: 'chat-1',
    title: 'Pi RPC & VRAM Handoff',
    workspacePath: 'C:/AI/Signature-Harness-1.0.0',
    thinkingLevel: 'low',
    createdAt: '2026-12-13T10:00:00Z',
    updatedAt: '2026-12-13T10:05:00Z',
    messages: [
      {
        id: 'm1',
        role: 'user',
        content: 'Describe the VRAM handoff.',
        createdAt: '2026-12-13T10:00:00Z',
      },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Use a lease-based VRAM coordinator.',
        createdAt: '2026-12-13T10:01:00Z',
        status: 'completed',
      },
    ],
  },
  {
    id: 'chat-2',
    title: 'Build Tooling',
    workspacePath: 'C:/AI/Signature-Harness-1.0.0',
    thinkingLevel: 'medium',
    createdAt: '2026-12-13T09:00:00Z',
    updatedAt: '2026-12-13T09:05:00Z',
    messages: [],
  },
];

function renderChatShell() {
  const chatAdapter = new FakeChatAdapter(SEED_THREADS);
  const modelsAdapter = new FakeModelsAdapter({
    status: { state: 'loaded', profileId: 'p-1', profileName: 'Qwen3.8-27B', generation: 1 },
  });
  const vramAdapter = new FakeVramAdapter();
  const registry = new FeatureModuleRegistry().register(chatFeatureModule);

  const container: AppContainer = {
    chatReader: chatAdapter,
    chatWriter: chatAdapter,
    chatStream: chatAdapter,
    modelCatalog: modelsAdapter,
    modelLifecycle: modelsAdapter,
    vramTelemetry: vramAdapter,
    vramControl: vramAdapter,
    registry,
    toolRenderers: createDefaultToolTraceRegistry(),
  };

  return render(
    <AppServicesProvider container={container}>
      <WorkbenchShell initialRoute="/chat" />
    </AppServicesProvider>,
  );
}

describe('Chat feature', () => {
  it('switches chats, updates thinking level, streams Pi coding trace + tok-speed status, and deletes a thread', async () => {
    const user = userEvent.setup();
    renderChatShell();

    const existingChatBtn = await screen.findByRole('button', {
      name: /^Pi RPC & VRAM Handoff/i,
    });
    await user.click(existingChatBtn);

    expect(await screen.findByText(/lease-based VRAM coordinator/i)).toBeInTheDocument();
    expect(screen.getByText(/^Pi$/i)).toBeInTheDocument();

    const thinkingSelect = screen.getByLabelText(/Thinking level/i);
    await user.selectOptions(thinkingSelect, 'high');
    expect((thinkingSelect as HTMLSelectElement).value).toBe('high');

    await user.click(screen.getByRole('button', { name: /New Chat/i }));

    const input = screen.getByLabelText(/Prompt input/i);
    await user.type(input, 'Test multi-chat streaming');
    await user.click(screen.getByRole('button', { name: /Send message/i }));

    await waitFor(() => {
      expect(screen.getByText(/Reply: Test multi-chat streaming/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Agent Trace/i)).toBeInTheDocument();
    expect(screen.getByText('48.2 tok/s')).toBeInTheDocument();

    // Context fill meter appears from the streamed context_updated event
    const meter = await screen.findByRole('meter', { name: /Context window usage/i });
    expect(meter).toHaveTextContent('12.0k / 65.5k ctx');
    expect(meter).toHaveTextContent('18.3%');

    const deleteBtn = screen.getByRole('button', { name: /Delete Build Tooling/i });
    await user.click(deleteBtn);
    await user.click(screen.getByRole('button', { name: /^Delete$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Build Tooling/i })).not.toBeInTheDocument();
    });
  });
});
