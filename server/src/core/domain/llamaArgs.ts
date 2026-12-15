import type { LlamaLaunchConfig, ModelLaunchConfig, ModelProfile } from '@signature-harness/contracts';
import { ValidationError } from '../errors.js';

const RESERVED_FLAGS = new Set([
  '--host',
  '-h',
  '--port',
  '-m',
  '--model',
  '--alias',
  '-a',
  '--mmproj',
  '-mm',
  '--ctx-size',
  '-c',
  '--gpu-layers',
  '--n-gpu-layers',
  '-ngl',
  '--flash-attn',
  '-fa',
  '--cache-type-k',
  '-ctk',
  '--cache-type-v',
  '-ctv',
  '--parallel',
  '-np',
]);

function assertLlamaConfig(config: ModelLaunchConfig): LlamaLaunchConfig {
  if (config.runtimeType === 'basalt') {
    throw new ValidationError('Expected llama-cpp launch configuration.');
  }
  return config;
}

export function sanitizeExtraArgs(extraArgs: readonly string[]): string[] {
  const cleaned: string[] = [];
  for (const raw of extraArgs) {
    const token = raw.trim();
    if (!token) continue;
    const flagName = token.split('=')[0].toLowerCase();
    if (RESERVED_FLAGS.has(flagName)) {
      throw new ValidationError(
        `Extra argument "${flagName}" is managed by profile configuration and cannot be overridden.`,
      );
    }
    cleaned.push(token);
  }
  return cleaned;
}

export function validateLaunchConfig(profile: Pick<ModelProfile, 'ggufPath' | 'config'>): void {
  if (!profile.ggufPath.trim()) {
    throw new ValidationError('GGUF model path is required.');
  }
  const config = assertLlamaConfig(profile.config);
  if (!Number.isInteger(config.contextWindow) || config.contextWindow < 512) {
    throw new ValidationError('Context window must be an integer >= 512.');
  }
  if (!Number.isInteger(config.maxTokens) || config.maxTokens < 128) {
    throw new ValidationError('Max tokens must be an integer >= 128.');
  }
  if (!Number.isInteger(config.gpuLayers) || config.gpuLayers < -1 || config.gpuLayers > 999) {
    throw new ValidationError('GPU layers must be -1 (all) or between 0 and 999.');
  }
  if (!Number.isInteger(config.parallelSlots) || config.parallelSlots < 1 || config.parallelSlots > 16) {
    throw new ValidationError('Parallel slots must be between 1 and 16.');
  }
  if (config.portMode === 'fixed') {
    if (
      config.fixedPort === undefined ||
      !Number.isInteger(config.fixedPort) ||
      config.fixedPort < 1024 ||
      config.fixedPort > 65535
    ) {
      throw new ValidationError('Fixed port must be an integer between 1024 and 65535.');
    }
  }
  sanitizeExtraArgs(config.extraArgs);
}

/**
 * Builds deterministic, loopback-pinned CLI arguments for `llama-server.exe`.
 */
export function buildLlamaServerArgs(profile: ModelProfile, boundPort: number): string[] {
  validateLaunchConfig(profile);
  const config = assertLlamaConfig(profile.config);
  const ngl = config.gpuLayers < 0 ? 999 : config.gpuLayers;

  const args: string[] = [
    '-m',
    profile.ggufPath,
    '--alias',
    profile.id,
    '--host',
    '127.0.0.1',
    '--port',
    String(boundPort),
    '--ctx-size',
    String(config.contextWindow),
    '-ngl',
    String(ngl),
    '--flash-attn',
    config.flashAttn ? 'on' : 'off',
    '-ctk',
    config.cacheTypeK,
    '-ctv',
    config.cacheTypeV,
    '-np',
    String(config.parallelSlots),
    '--jinja',
  ];

  if (profile.mmprojPath?.trim()) {
    args.push('--mmproj', profile.mmprojPath.trim());
  }

  args.push(...sanitizeExtraArgs(config.extraArgs));
  return args;
}
