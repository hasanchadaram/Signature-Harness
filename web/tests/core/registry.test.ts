import { describe, expect, it } from 'vitest';
import type { FeatureModule } from '@/core/extensions/contracts';
import { FeatureModuleRegistry } from '@/core/extensions/registry';

function dummyModule(id: string, order: number): FeatureModule {
  return {
    id,
    order,
    nav: {
      id: `nav-${id}`,
      label: id.toUpperCase(),
      route: `/${id}`,
      icon: () => null,
    },
    headerSlot: {
      id: `slot-${id}`,
      order,
      render: () => null,
    },
    view: {
      route: `/${id}`,
      title: id,
      render: () => null,
    },
  };
}

describe('FeatureModuleRegistry', () => {
  it('orders nav items and header slots deterministically by order', () => {
    const registry = new FeatureModuleRegistry()
      .register(dummyModule('beta', 20))
      .register(dummyModule('alpha', 10));

    expect(registry.getNavItems().map((item) => item.id)).toEqual(['nav-alpha', 'nav-beta']);
    expect(registry.getHeaderSlots().map((slot) => slot.id)).toEqual(['slot-alpha', 'slot-beta']);
  });

  it('resolves nested sub-routes to their owning view contribution', () => {
    const registry = new FeatureModuleRegistry().register(dummyModule('chat', 10));
    expect(registry.getView('/chat/thread-123')?.route).toBe('/chat');
    expect(registry.getView('/unknown')).toBeUndefined();
  });

  it('rejects duplicate module IDs', () => {
    const registry = new FeatureModuleRegistry().register(dummyModule('chat', 10));
    expect(() => registry.register(dummyModule('chat', 20))).toThrow(/already registered/i);
  });
});
