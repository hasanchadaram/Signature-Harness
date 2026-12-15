import type { ModelRuntimeAdapter } from '../ports/runtimePort.js';
import type {
  BusyGuard,
  ResidencyProvider,
  ServerExtensionContext,
  ServerExtensionModule,
} from './contracts.js';

export class ModelRuntimeRegistry {
  private readonly adapters = new Map<string, ModelRuntimeAdapter>();

  register(adapter: ModelRuntimeAdapter): this {
    if (this.adapters.has(adapter.runtimeType)) {
      throw new Error(`Model runtime adapter "${adapter.runtimeType}" is already registered.`);
    }
    this.adapters.set(adapter.runtimeType, adapter);
    return this;
  }

  get(runtimeType: string): ModelRuntimeAdapter | undefined {
    return this.adapters.get(runtimeType);
  }

  listTypes(): string[] {
    return Array.from(this.adapters.keys()).sort();
  }
}

export class ServerExtensionRegistry {
  private readonly modules = new Map<string, ServerExtensionModule>();

  register(module: ServerExtensionModule): this {
    if (this.modules.has(module.id)) {
      throw new Error(`Server extension module "${module.id}" is already registered.`);
    }
    this.modules.set(module.id, module);
    return this;
  }

  getAll(): ServerExtensionModule[] {
    return Array.from(this.modules.values()).sort((a, b) => a.order - b.order);
  }

  collectEngineExtensions(): string[] {
    const out: string[] = [];
    for (const mod of this.getAll()) {
      for (const extPath of mod.getEngineExtensions?.() ?? []) {
        if (!out.includes(extPath)) {
          out.push(extPath);
        }
      }
    }
    return out;
  }

  async startAll(ctx: ServerExtensionContext): Promise<void> {
    for (const mod of this.getAll()) {
      await mod.onStart?.(ctx);
    }
  }

  async stopAll(): Promise<void> {
    const reversed = [...this.getAll()].reverse();
    for (const mod of reversed) {
      await mod.onStop?.();
    }
  }
}

export class ExtensionCoordinationState {
  private readonly residencyProviders: ResidencyProvider[] = [];
  private readonly busyGuards: BusyGuard[] = [];

  registerResidencyProvider(provider: ResidencyProvider): void {
    this.residencyProviders.push(provider);
  }

  getResidencyProviders(): readonly ResidencyProvider[] {
    return this.residencyProviders;
  }

  registerBusyGuard(guard: BusyGuard): void {
    this.busyGuards.push(guard);
  }

  getBusyReason(): string | null {
    for (const guard of this.busyGuards) {
      const reason = guard.busyReason();
      if (reason) return reason;
    }
    return null;
  }
}
