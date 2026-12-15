import path from 'node:path';
import type { BasaltLaunchConfig } from '@signature-harness/contracts';
import { describe, expect, it } from 'vitest';
import {
  buildBasaltServerArgs,
  isBasaltVisionEnabled,
  validateBasaltLaunchConfig,
} from '../../src/core/domain/basaltArgs.js';
import {
  parseBasaltConfigJson,
  stripJsonLineComments,
} from '../../src/core/domain/basaltConfigParser.js';
import { ValidationError } from '../../src/core/errors.js';

function makeModelConfig(overrides?: Partial<BasaltLaunchConfig>): BasaltLaunchConfig {
  return {
    runtimeType: 'basalt',
    launchMode: 'model',
    modelPath: 'C:/AI/models/Qwen4-35B-A3B-NVFP4.basalt',
    alias: 'qwen4',
    contextWindow: 128768,
    maxTokens: 16384,
    reasoning: true,
    kv: 'int8',
    gpu: '0',
    vision: 'dynamic',
    maxRunning: 2,
    vramReserveMib: 700,
    ramReserveMib: 1024,
    reasoningEffort: 'high',
    portMode: 'auto',
    extraArgs: [],
    ...overrides,
  };
}

describe('buildBasaltServerArgs', () => {
  it('builds loopback-pinned args for model mode with optional Basalt flags', () => {
    const cfg = makeModelConfig({
      openBrowser: true,
      extraArgs: ['--spec', '8', '--temperature', '0.6'],
    });
    const args = buildBasaltServerArgs('prof-1', cfg, 8080);

    expect(args).toEqual([
      'serve',
      '--model',
      path.resolve('C:/AI/models/Qwen4-35B-A3B-NVFP4.basalt'),
      '--alias',
      'qwen4',
      '--max-context',
      '128768',
      '--kv',
      'int8',
      '--gpu',
      '0',
      '--vision',
      'dynamic',
      '--max-running',
      '2',
      '--vram-reserve-mib',
      '700',
      '--ram-reserve-mib',
      '1024',
      '--reasoning-effort',
      'high',
      '--host',
      '127.0.0.1',
      '--port',
      '8080',
      '--health-loading',
      '503',
      '--open',
      '--spec',
      '8',
      '--temperature',
      '0.6',
    ]);
  });

  it('builds config mode args without --model or --alias and enforces reserved flags', () => {
    const cfg: BasaltLaunchConfig = {
      runtimeType: 'basalt',
      launchMode: 'config',
      configPath: 'C:/AI/basalt/basalt_config.json',
      alias: 'qwen4',
      contextWindow: 128768,
      maxTokens: 16384,
      reasoning: true,
      portMode: 'fixed',
      fixedPort: 8080,
      extraArgs: ['--fit-max-tokens'],
    };

    const args = buildBasaltServerArgs('prof-2', cfg, 8080);
    expect(args).toEqual([
      'serve',
      '--config',
      path.resolve('C:/AI/basalt/basalt_config.json'),
      '--host',
      '127.0.0.1',
      '--port',
      '8080',
      '--health-loading',
      '503',
      '--fit-max-tokens',
    ]);
    expect(args).not.toContain('--model');
    expect(args).not.toContain('--alias');

    expect(() =>
      buildBasaltServerArgs('prof-2', { ...cfg, extraArgs: ['--model', 'foo.basalt'] }, 8080),
    ).toThrow(ValidationError);

    expect(() =>
      buildBasaltServerArgs('prof-2', { ...cfg, extraArgs: ['--alias=other'] }, 8080),
    ).toThrow(ValidationError);
  });

  it('validates bounds, GPU/vision formats, and vision helper', () => {
    expect(isBasaltVisionEnabled('dynamic')).toBe(true);
    expect(isBasaltVisionEnabled('0')).toBe(true);
    expect(isBasaltVisionEnabled('off')).toBe(false);
    expect(isBasaltVisionEnabled(undefined)).toBe(false);

    expect(() => validateBasaltLaunchConfig(makeModelConfig({ gpu: 'invalid' }))).toThrow(
      ValidationError,
    );
    expect(() => validateBasaltLaunchConfig(makeModelConfig({ vision: 'bad' }))).toThrow(
      ValidationError,
    );
    expect(() =>
      validateBasaltLaunchConfig(makeModelConfig({ portMode: 'fixed', fixedPort: 80 })),
    ).toThrow(ValidationError);

    expect(() => validateBasaltLaunchConfig(makeModelConfig({ ramReserveMib: -1 }))).toThrow(
      ValidationError,
    );
    expect(() => validateBasaltLaunchConfig(makeModelConfig({ ramReserveMib: 1.5 }))).toThrow(
      ValidationError,
    );
    expect(() =>
      validateBasaltLaunchConfig(makeModelConfig({ ramReserveMib: 1_048_577 })),
    ).toThrow(ValidationError);
    expect(() =>
      validateBasaltLaunchConfig(makeModelConfig({ ramReserveMib: 131_072 })),
    ).not.toThrow();

    const zeroGuardArgs = buildBasaltServerArgs('prof-zero', makeModelConfig({ ramReserveMib: 0 }), 8080);
    expect(zeroGuardArgs).toContain('--ram-reserve-mib');
    expect(zeroGuardArgs[zeroGuardArgs.indexOf('--ram-reserve-mib') + 1]).toBe('0');

    const defaultRamArgs = buildBasaltServerArgs(
      'prof-default',
      makeModelConfig({ ramReserveMib: undefined }),
      8080,
    );
    expect(defaultRamArgs).toContain('--ram-reserve-mib');
    expect(defaultRamArgs[defaultRamArgs.indexOf('--ram-reserve-mib') + 1]).toBe('2048');

    expect(() =>
      buildBasaltServerArgs(
        'prof-reserved',
        makeModelConfig({ extraArgs: ['--ram-reserve-mib', '512'] }),
        8080,
      ),
    ).toThrow(ValidationError);
  });
});

describe('basaltConfigParser', () => {
  it('strips // comments outside quoted strings without corrupting paths/URLs', () => {
    const raw = `{
      // leading comment
      "version": 2,
      "engine": { "kv": "fp16", "max-context": 32768, "ram-reserve-mib": 2048 }, // inline comment
      "models": [
        {
          "model": "./packs/Qwen4.basalt", // model file
          "alias": "qwen4",
          "gpu": 0,
          "kv": "int8",
          "max-context": 128768,
          "vision": "dynamic",
          "ram-reserve-mib": 1024
        },
        {
          "model": "./packs/Fallback.basalt",
          "alias": "fallback"
        }
      ],
      "server": { "port": 8080, "open": true }
    }`;

    const stripped = stripJsonLineComments(raw);
    expect(stripped).not.toContain('leading comment');

    const parsed = parseBasaltConfigJson(raw, 'C:/AI/basalt/basalt_config.json');
    expect(parsed.version).toBe(2);
    expect(parsed.port).toBe(8080);
    expect(parsed.openBrowser).toBe(true);
    expect(parsed.models).toEqual([
      {
        alias: 'qwen4',
        modelPath: path.resolve('C:/AI/basalt', './packs/Qwen4.basalt'),
        contextWindow: 128768,
        kv: 'int8',
        gpu: '0',
        vision: 'dynamic',
        ramReserveMib: 1024,
      },
      {
        alias: 'fallback',
        modelPath: path.resolve('C:/AI/basalt', './packs/Fallback.basalt'),
        contextWindow: 32768,
        kv: 'fp16',
        ramReserveMib: 2048,
      },
    ]);

    const withUrl = stripJsonLineComments('{"note":"http://127.0.0.1:8080"} // comment');
    expect(JSON.parse(withUrl)).toEqual({ note: 'http://127.0.0.1:8080' });
  });

  it('rejects v1 or malformed Basalt configs', () => {
    expect(() => parseBasaltConfigJson('{"version":1,"models":[]}', 'C:/AI/basalt_config.json')).toThrow(
      ValidationError,
    );
    expect(() => parseBasaltConfigJson('{"version":2,"models":[]}', 'C:/AI/basalt_config.json')).toThrow(
      ValidationError,
    );
  });
});
