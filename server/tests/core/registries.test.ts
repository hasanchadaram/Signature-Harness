import { describe, expect, it, vi } from 'vitest';
import { RuntimeEventBus } from '../../src/core/events/eventBus.js';
import type { ServerExtensionModule } from '../../src/core/extensions/contracts.js';
import { ModelRuntimeRegistry, ServerExtensionRegistry } from '../../src/core/extensions/registry.js';
import {
  isConfigInspectableRuntimeAdapter,
  type ModelRuntimeAdapter,
} from '../../src/core/ports/runtimePort.js';

describe('Core registries and RuntimeEventBus', () => {
  it('publishes typed events and supports unsubscription', () => {
    const bus = new RuntimeEventBus();
    const seen: number[] = [];
    const unsub = bus.on('model.state', ({ status }) => seen.push(status.generation));
    bus.emit('model.state', { status: { state: 'unloaded', generation: 1 } });
    unsub();
    bus.emit('model.state', { status: { state: 'loaded', generation: 2 } });
    expect(seen).toEqual([1]);
  });

  it('orders ServerExtensionModules, rejects duplicates, and collects Engine extensions', () => {
    const extA: ServerExtensionModule = {
      id: 'a',
      order: 20,
      registerRoutes: vi.fn(),
      getEngineExtensions: () => ['/ext/a.ts'],
    };
    const extB: ServerExtensionModule = {
      id: 'b',
      order: 10,
      registerRoutes: vi.fn(),
      getEngineExtensions: () => ['/ext/b.ts', '/ext/a.ts'],
    };

    const registry = new ServerExtensionRegistry().register(extA).register(extB);
    expect(registry.getAll().map((m) => m.id)).toEqual(['b', 'a']);
    expect(registry.collectEngineExtensions()).toEqual(['/ext/b.ts', '/ext/a.ts']);
    expect(() => registry.register(extA)).toThrow(/already registered/i);
  });

  it('registers ModelRuntimeAdapters by runtimeType and rejects duplicates', () => {
    const fakeAdapter = { runtimeType: 'llama-cpp' } as ModelRuntimeAdapter;
    const registry = new ModelRuntimeRegistry().register(fakeAdapter);
    expect(registry.get('llama-cpp')).toBe(fakeAdapter);
    expect(registry.listTypes()).toEqual(['llama-cpp']);
    expect(() => registry.register(fakeAdapter)).toThrow(/already registered/i);
  });

  it('narrows optional ConfigInspectableRuntimeAdapter capabilities cleanly', async () => {
    const plain = { runtimeType: 'llama-cpp' } as ModelRuntimeAdapter;
    const inspectable = {
      runtimeType: 'basalt',
      inspectConfig: async (configPath: string) => ({ configPath }),
    } as unknown as ModelRuntimeAdapter;

    expect(isConfigInspectableRuntimeAdapter(undefined)).toBe(false);
    expect(isConfigInspectableRuntimeAdapter(plain)).toBe(false);
    expect(isConfigInspectableRuntimeAdapter(inspectable)).toBe(true);
    if (isConfigInspectableRuntimeAdapter(inspectable)) {
      await expect(inspectable.inspectConfig('basalt.json')).resolves.toEqual({
        configPath: 'basalt.json',
      });
    }
  });
});
