import type { ModelProfile } from '@signature-harness/contracts';
import { describe, expect, it } from 'vitest';
import { buildLlamaServerArgs } from '../../src/core/domain/llamaArgs.js';
import { ValidationError } from '../../src/core/errors.js';

function makeProfile(overrides?: Partial<ModelProfile>): ModelProfile {
  return {
    id: 'prof-1',
    name: 'Qwen3.8-27B',
    buildId: 'build-1',
    ggufPath: 'C:/AI/models/qwen.gguf',
    createdAt: '2026-12-13T00:00:00Z',
    updatedAt: '2026-12-13T00:00:00Z',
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
    ...overrides,
  };
}

describe('buildLlamaServerArgs', () => {
  it('builds loopback-pinned llama-server CLI flags with -ngl 999 for all layers and optional mmproj', () => {
    const profile = makeProfile({
      mmprojPath: 'C:/AI/models/mmproj.gguf',
      config: {
        ...makeProfile().config,
        extraArgs: ['--temp', '0.6'],
      },
    });
    const args = buildLlamaServerArgs(profile, 8089);
    expect(args).toEqual([
      '-m',
      'C:/AI/models/qwen.gguf',
      '--alias',
      'prof-1',
      '--host',
      '127.0.0.1',
      '--port',
      '8089',
      '--ctx-size',
      '65536',
      '-ngl',
      '999',
      '--flash-attn',
      'on',
      '-ctk',
      'q8_0',
      '-ctv',
      'q8_0',
      '-np',
      '1',
      '--jinja',
      '--mmproj',
      'C:/AI/models/mmproj.gguf',
      '--temp',
      '0.6',
    ]);
  });

  it('rejects reserved flags in extraArgs and invalid numeric bounds', () => {
    expect(() =>
      buildLlamaServerArgs(
        makeProfile({
          config: { ...makeProfile().config, extraArgs: ['--port=9999'] },
        }),
        8081,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      buildLlamaServerArgs(
        makeProfile({
          config: { ...makeProfile().config, contextWindow: 128 },
        }),
        8081,
      ),
    ).toThrow(/Context window/);

    expect(() =>
      buildLlamaServerArgs(
        makeProfile({
          config: { ...makeProfile().config, portMode: 'fixed', fixedPort: 80 },
        }),
        80,
      ),
    ).toThrow(/Fixed port/);
  });
});
