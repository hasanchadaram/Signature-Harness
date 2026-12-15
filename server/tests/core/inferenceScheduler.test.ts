import type { ActiveModelStatus } from '@signature-harness/contracts';
import { describe, expect, it } from 'vitest';
import { ServiceUnavailableError } from '../../src/core/errors.js';
import type { ActiveModelCoordinatorPort } from '../../src/core/ports/runtimePort.js';
import {
  LOCAL_PROVIDER_ID,
  LocalInferenceScheduler,
} from '../../src/core/runtime/inferenceScheduler.js';

function createCoordinator(status: ActiveModelStatus): ActiveModelCoordinatorPort {
  return {
    getActiveStatus: () => status,
    getLogs: () => [],
    loadProfile: async () => status,
    unloadActive: async () => status,
  };
}

describe('LocalInferenceScheduler', () => {
  it('resolves llama-cpp loaded model with normalized /v1 baseUrl and text-only input', () => {
    const scheduler = new LocalInferenceScheduler(
      createCoordinator({
        state: 'loaded',
        generation: 1,
        profileId: 'prof-1',
        profileName: 'Qwen 27B',
        baseUrl: 'http://127.0.0.1:18083/',
        contextWindow: 65536,
        maxTokens: 16384,
        reasoning: true,
        supportsVision: false,
      }),
    );

    expect(scheduler.resolveActiveModel()).toEqual({
      id: 'prof-1',
      name: 'Qwen 27B (Local)',
      api: 'openai-completions',
      provider: LOCAL_PROVIDER_ID,
      baseUrl: 'http://127.0.0.1:18083/v1',
      reasoning: true,
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 65536,
      maxTokens: 16384,
    });
    expect(scheduler.getActiveContextWindow()).toBe(65536);
  });

  it('prefers apiModelId and enables image input when supportsVision is true (e.g. Basalt)', () => {
    const scheduler = new LocalInferenceScheduler(
      createCoordinator({
        state: 'loaded',
        generation: 2,
        profileId: 'prof-basalt',
        profileName: 'Qwen4 Basalt',
        apiModelId: 'qwen4',
        baseUrl: 'http://127.0.0.1:8080',
        contextWindow: 128768,
        maxTokens: 16384,
        reasoning: false,
        supportsVision: true,
      }),
    );

    expect(scheduler.resolveActiveModel()).toMatchObject({
      id: 'qwen4',
      name: 'Qwen4 Basalt (Local)',
      baseUrl: 'http://127.0.0.1:8080/v1',
      reasoning: false,
      input: ['text', 'image'],
      contextWindow: 128768,
    });
  });

  it.each<ActiveModelStatus['state']>(['unloaded', 'loading', 'unloading', 'error'])(
    'throws NO_MODEL_LOADED and returns null contextWindow when state is %s',
    (state) => {
      const scheduler = new LocalInferenceScheduler(
        createCoordinator({
          state,
          generation: 1,
          profileId: 'prof-1',
          baseUrl: 'http://127.0.0.1:18083',
          contextWindow: 32768,
        }),
      );

      expect(() => scheduler.resolveActiveModel()).toThrowError(ServiceUnavailableError);
      try {
        scheduler.resolveActiveModel();
      } catch (err) {
        expect(err).toBeInstanceOf(ServiceUnavailableError);
        expect((err as ServiceUnavailableError).code).toBe('NO_MODEL_LOADED');
      }
      expect(scheduler.getActiveContextWindow()).toBeNull();
    },
  );

  it('acquires and releases inference slot and respects pre-aborted AbortSignal', async () => {
    const scheduler = new LocalInferenceScheduler(
      createCoordinator({ state: 'unloaded', generation: 0 }),
    );

    const release = await scheduler.acquireInferenceSlot();
    expect(typeof release).toBe('function');
    release();

    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    await expect(
      scheduler.acquireInferenceSlot({ signal: controller.signal }),
    ).rejects.toThrow('cancelled');
  });
});
