import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import type { BasaltConfigInspection } from '@/core/domain/models';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { chatFeatureModule } from '@/features/chat';
import { modelsFeatureModule } from '@/features/models';
import { vramFeatureModule } from '@/features/vram';
import { WorkbenchShell } from '@/shell/WorkbenchShell';
import { FakeChatAdapter } from '../fakes/fakeChatAdapter';
import { FakeModelsAdapter } from '../fakes/fakeModelsAdapter';
import { FakeVramAdapter } from '../fakes/fakeVramAdapter';

function renderModelsShell(options?: {
  basaltInspections?: Record<string, BasaltConfigInspection>;
}) {
  const chatAdapter = new FakeChatAdapter();
  const modelsAdapter = new FakeModelsAdapter({
    basaltInspections: options?.basaltInspections,
    builds: [
      {
        id: 'b-1',
        name: 'llama-b12627',
        runtimeType: 'llama-cpp',
        executablePath: 'C:/AI/llama-cuda/llama-server.exe',
        createdAt: '2026-12-13T00:00:00Z',
        updatedAt: '2026-12-13T00:00:00Z',
      },
    ],
    profiles: [
      {
        id: 'p-1',
        name: 'Qwen3.8-27B · 64k',
        buildId: 'b-1',
        ggufPath: 'C:/AI/models/Qwen3.8-27B.gguf',
        config: {
          contextWindow: 65536,
          maxTokens: 16384,
          reasoning: true,
          gpuLayers: -1,
          flashAttn: true,
          cacheTypeK: 'q8_0',
          cacheTypeV: 'q8_0',
          parallelSlots: 1,
          portMode: 'auto',
          extraArgs: [],
        },
        createdAt: '2026-12-13T00:00:00Z',
        updatedAt: '2026-12-13T00:00:00Z',
      },
    ],
  });
  const vramAdapter = new FakeVramAdapter();
  const registry = new FeatureModuleRegistry()
    .register(chatFeatureModule)
    .register(modelsFeatureModule)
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

  return {
    modelsAdapter,
    ...render(
      <AppServicesProvider container={container}>
        <WorkbenchShell initialRoute="/models" />
      </AppServicesProvider>,
    ),
  };
}

describe('Models feature', () => {
  it('displays profiles, duplicates a profile, loads/unloads, and updates the header pill', async () => {
    const user = userEvent.setup();
    renderModelsShell();

    expect(await screen.findByText('Qwen3.8-27B · 64k')).toBeInTheDocument();
    const pill = screen.getByRole('button', { name: /Manage local models/i });
    expect(pill).toHaveTextContent('No model');

    await user.click(screen.getByRole('button', { name: /Duplicate profile Qwen3\.8-27B/i }));
    expect(await screen.findByText('Qwen3.8-27B · 64k (Copy)')).toBeInTheDocument();

    const loadButtons = screen.getAllByRole('button', { name: /^Load$/i });
    await user.click(loadButtons[0]);

    await waitFor(() => {
      expect(pill).toHaveTextContent('Qwen3.8-27B · 64k');
    });

    const unloadButtons = screen.getAllByRole('button', { name: /^Unload$/i });
    await user.click(unloadButtons[0]);

    await waitFor(() => {
      expect(pill).toHaveTextContent('No model');
    });
  });

  it('registers a Basalt build, creates a --config profile via inspection, loads it, and displays Open Console link', async () => {
    const user = userEvent.setup();
    renderModelsShell();

    expect(await screen.findByText('Qwen3.8-27B · 64k')).toBeInTheDocument();

    // Register a Basalt build
    await user.click(screen.getByRole('button', { name: /Add Build/i }));
    await user.selectOptions(screen.getByLabelText(/Runtime Engine/i), 'basalt');
    await user.type(screen.getByLabelText(/Build Name/i), 'basalt-v0.7.3');
    await user.type(screen.getByLabelText(/basalt\.exe Path/i), 'C:/AI/basalt/bin/basalt.exe');
    await user.click(screen.getByRole('button', { name: /Save Build/i }));

    expect(await screen.findByText('basalt-v0.7.3')).toBeInTheDocument();

    // Create a Basalt --config profile and inspect basalt_config.json
    await user.click(screen.getByRole('button', { name: /New Profile/i }));
    await user.selectOptions(screen.getByLabelText(/Engine Build/i), 'build-1');
    await user.click(screen.getByRole('button', { name: /Config File \(basalt_config\.json\)/i }));
    await user.type(
      screen.getByLabelText(/Basalt Config JSON Path/i),
      'C:/AI/basalt/basalt_config.json',
    );
    await user.click(screen.getByRole('button', { name: /^Inspect$/i }));

    expect(await screen.findByText(/Detected 1 model/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Create Profile/i }));

    expect(await screen.findByText('qwen4')).toBeInTheDocument();

    const loadButtons = screen.getAllByRole('button', { name: /^Load$/i });
    await user.click(loadButtons[loadButtons.length - 1]);

    const consoleLink = await screen.findByRole('link', { name: /Open Console/i });
    expect(consoleLink).toHaveAttribute('href', 'http://127.0.0.1:8080');
  });

  it('displays inspected ram-reserve-mib and persists RAM Reserve MiB (including 0) in Basalt model mode', async () => {
    const user = userEvent.setup();
    const { modelsAdapter } = renderModelsShell({
      basaltInspections: {
        'C:/AI/basalt/basalt_config.json': {
          configPath: 'C:/AI/basalt/basalt_config.json',
          version: 2,
          port: 8080,
          models: [
            {
              alias: 'qwen4',
              modelPath: 'C:/AI/basalt/models/Qwen4-35B-A3B-NVFP4.basalt',
              contextWindow: 128768,
              kv: 'int8',
              gpu: '0',
              vision: 'dynamic',
              ramReserveMib: 1024,
            },
          ],
        },
      },
    });

    expect(await screen.findByText('Qwen3.8-27B · 64k')).toBeInTheDocument();

    // Register a Basalt build
    await user.click(screen.getByRole('button', { name: /Add Build/i }));
    await user.selectOptions(screen.getByLabelText(/Runtime Engine/i), 'basalt');
    await user.type(screen.getByLabelText(/Build Name/i), 'basalt-v0.7.3');
    await user.type(screen.getByLabelText(/basalt\.exe Path/i), 'C:/AI/basalt/bin/basalt.exe');
    await user.click(screen.getByRole('button', { name: /Save Build/i }));
    expect(await screen.findByText('basalt-v0.7.3')).toBeInTheDocument();

    // Opening New Profile with a Basalt build defaults to model mode with RAM Reserve MiB = 2048
    await user.click(screen.getByRole('button', { name: /New Profile/i }));
    await user.selectOptions(screen.getByLabelText(/Engine Build/i), 'build-1');
    expect(screen.getByLabelText(/^RAM Reserve MiB$/i)).toHaveValue(2048);

    // Clearing RAM Reserve MiB in model mode falls back to 2048 on submit
    await user.type(screen.getByLabelText(/Profile Name/i), 'Qwen4 Default Ram');
    await user.type(
      screen.getByLabelText(/Basalt Pack Path \(\.basalt\)/i),
      'C:/AI/basalt/models/Qwen4-35B-A3B-NVFP4.basalt',
    );
    await user.clear(screen.getByLabelText(/^RAM Reserve MiB$/i));
    await user.click(screen.getByRole('button', { name: /Create Profile/i }));
    expect(await screen.findByText('Qwen4 Default Ram')).toBeInTheDocument();

    // Verify inspected config surfaces ram-res 1024 MiB in config mode
    await user.click(screen.getByRole('button', { name: /New Profile/i }));
    await user.selectOptions(screen.getByLabelText(/Engine Build/i), 'build-1');
    await user.click(screen.getByRole('button', { name: /Config File \(basalt_config\.json\)/i }));
    await user.type(
      screen.getByLabelText(/Basalt Config JSON Path/i),
      'C:/AI/basalt/basalt_config.json',
    );
    await user.click(screen.getByRole('button', { name: /^Inspect$/i }));
    expect(await screen.findByText(/ram-res 1024 MiB/i)).toBeInTheDocument();

    // Switch to model mode, enter a pack path and RAM Reserve MiB = 0, and submit
    await user.click(screen.getByRole('button', { name: /Model File \(\.basalt\)/i }));
    const profileNameInput = screen.getByLabelText(/Profile Name/i);
    await user.clear(profileNameInput);
    await user.type(profileNameInput, 'Qwen4 Model Mode');
    await user.type(
      screen.getByLabelText(/Basalt Pack Path \(\.basalt\)/i),
      'C:/AI/basalt/models/Qwen4-35B-A3B-NVFP4.basalt',
    );
    const ramReserveInput = screen.getByLabelText(/^RAM Reserve MiB$/i);
    expect(ramReserveInput).toHaveValue(1024);
    await user.clear(ramReserveInput);
    await user.type(ramReserveInput, '0');
    await user.click(screen.getByRole('button', { name: /Create Profile/i }));

    expect(await screen.findByText('Qwen4 Model Mode')).toBeInTheDocument();
    const profiles = await modelsAdapter.listProfiles();
    const defaultRamProfile = profiles.find((p) => p.name === 'Qwen4 Default Ram');
    expect(defaultRamProfile?.config).toMatchObject({
      runtimeType: 'basalt',
      launchMode: 'model',
      ramReserveMib: 2048,
    });
    const created = profiles.find((p) => p.name === 'Qwen4 Model Mode');
    expect(created?.config).toMatchObject({
      runtimeType: 'basalt',
      launchMode: 'model',
      ramReserveMib: 0,
    });
  });
});
