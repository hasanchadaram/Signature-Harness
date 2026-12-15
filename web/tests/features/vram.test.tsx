import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import type { ManagedModelResidency } from '@/core/domain/vram';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { chatFeatureModule } from '@/features/chat';
import { vramFeatureModule } from '@/features/vram';
import { WorkbenchShell } from '@/shell/WorkbenchShell';
import { FakeChatAdapter } from '../fakes/fakeChatAdapter';
import { FakeModelsAdapter } from '../fakes/fakeModelsAdapter';
import { FakeVramAdapter } from '../fakes/fakeVramAdapter';

const SEED_MODELS: ManagedModelResidency[] = [
  {
    id: 'm-orch',
    modelName: 'Qwen3-14B-Instruct-Q5_K_M',
    backend: 'llama.cpp',
    role: 'Local LLM',
    vramMib: 10_420,
    state: 'idle',
    initiatedByHarness: true,
    canUnload: true,
    loadedAt: '2026-12-13T10:00:00Z',
  },
  {
    id: 'm-aux',
    modelName: 'Qwen3-4B-Draft',
    backend: 'llama.cpp',
    role: 'Aux Model',
    vramMib: 3_200,
    state: 'idle',
    initiatedByHarness: true,
    canUnload: true,
    loadedAt: '2026-12-13T10:05:00Z',
  },
];

function renderVramShell() {
  const chatAdapter = new FakeChatAdapter();
  const modelsAdapter = new FakeModelsAdapter();
  const vramAdapter = new FakeVramAdapter({ initialModels: SEED_MODELS });
  const registry = new FeatureModuleRegistry()
    .register(chatFeatureModule)
    .register(vramFeatureModule);

  const container: AppContainer = {
    chatReader: chatAdapter,
    chatWriter: chatAdapter,
    chatStream: chatAdapter,
    modelCatalog: modelsAdapter,
    modelLifecycle: modelsAdapter,
    vramTelemetry: vramAdapter,
    vramControl: vramAdapter,
    registry,
  };

  return render(
    <AppServicesProvider container={container}>
      <WorkbenchShell initialRoute="/chat" />
    </AppServicesProvider>,
  );
}

describe('VRAM Monitor feature', () => {
  it('renders live VRAM pill in header slot, opens inspector in portal, and unloads harness-initiated models', async () => {
    const user = userEvent.setup();
    renderVramShell();

    const pill = await screen.findByRole('button', { name: /Inspect VRAM and loaded models/i });
    expect(pill).toHaveTextContent('2');
    expect(screen.queryByRole('button', { name: /Switch to (light|dark) theme/i })).toBeNull();

    await user.click(pill);

    const dialog = await screen.findByRole('dialog', { name: /VRAM & Harness Models/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog.closest('header')).toBeNull();
    expect(screen.getByText('Qwen3-14B-Instruct-Q5_K_M')).toBeInTheDocument();
    expect(screen.getByText('Qwen3-4B-Draft')).toBeInTheDocument();
    expect(screen.getAllByText('Initiated by Harness')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: /Unload Qwen3-4B-Draft/i }));

    await waitFor(() => {
      expect(screen.queryByText('Qwen3-4B-Draft')).not.toBeInTheDocument();
    });
    expect(pill).toHaveTextContent('1');
  });
});
