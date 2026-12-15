import { ServiceUnavailableError } from '../errors.js';
import type {
  EngineModelDescriptor,
  InferenceSchedulerPort,
  InferenceSlotOptions,
} from '../ports/inferenceSchedulerPort.js';
import type { ActiveModelCoordinatorPort } from '../ports/runtimePort.js';

export const LOCAL_PROVIDER_ID = 'signature-local';

/**
 * Resolves the currently loaded local runtime handle into an in-memory
 * `@signature-harness/ai` model descriptor without reading or mutating any `models.json`.
 */
export class LocalInferenceScheduler implements InferenceSchedulerPort {
  private readonly modelCoordinator: ActiveModelCoordinatorPort;

  constructor(modelCoordinator: ActiveModelCoordinatorPort) {
    this.modelCoordinator = modelCoordinator;
  }

  resolveActiveModel(): EngineModelDescriptor {
    const active = this.modelCoordinator.getActiveStatus();
    if (active.state !== 'loaded' || !active.profileId || !active.baseUrl) {
      throw new ServiceUnavailableError(
        'No local model is loaded. Load a model profile on the Models page first.',
        'NO_MODEL_LOADED',
      );
    }

    const baseUrl = `${active.baseUrl.replace(/\/+$/, '')}/v1`;
    return {
      id: active.apiModelId ?? active.profileId,
      name: `${active.profileName ?? active.profileId} (Local)`,
      api: 'openai-completions',
      provider: LOCAL_PROVIDER_ID,
      baseUrl,
      reasoning: Boolean(active.reasoning),
      input: active.supportsVision ? ['text', 'image'] : ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: active.contextWindow ?? 32_768,
      maxTokens: active.maxTokens ?? 16_384,
    };
  }

  getActiveContextWindow(): number | null {
    const active = this.modelCoordinator.getActiveStatus();
    if (active.state !== 'loaded') return null;
    return active.contextWindow ?? null;
  }

  async acquireInferenceSlot(options?: InferenceSlotOptions): Promise<() => void> {
    options?.signal?.throwIfAborted();
    return () => {};
  }
}
