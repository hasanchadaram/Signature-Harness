import type {
  FeatureModule,
  HeaderSlotContribution,
  NavContribution,
  RailSlotContribution,
  ViewContribution,
} from './contracts';

/**
 * Central extension registry holding feature contributions sorted by registration order.
 */
export class FeatureModuleRegistry {
  private readonly modules = new Map<string, FeatureModule>();

  register(module: FeatureModule): this {
    if (this.modules.has(module.id)) {
      throw new Error(`Feature module "${module.id}" is already registered.`);
    }
    this.modules.set(module.id, module);
    return this;
  }

  getAllModules(): FeatureModule[] {
    return Array.from(this.modules.values()).sort((a, b) => a.order - b.order);
  }

  getNavItems(): NavContribution[] {
    return this.getAllModules()
      .flatMap((module) => (module.nav ? [module.nav] : []));
  }

  getHeaderSlots(): HeaderSlotContribution[] {
    return this.getAllModules()
      .flatMap((module) => (module.headerSlot ? [module.headerSlot] : []))
      .sort((a, b) => a.order - b.order);
  }

  getRailSlots(): RailSlotContribution[] {
    return this.getAllModules()
      .flatMap((module) => (module.railSlot ? [module.railSlot] : []))
      .sort((a, b) => a.order - b.order);
  }

  getView(route: string): ViewContribution | undefined {
    const normalized = route.trim() || '/chat';
    for (const module of this.getAllModules()) {
      const view = module.view;
      if (!view) continue;
      if (normalized === view.route || normalized.startsWith(`${view.route}/`)) {
        return view;
      }
    }
    return undefined;
  }
}
