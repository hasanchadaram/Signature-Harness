import path from 'node:path';
import type {
  BasaltKvType,
  BasaltLaunchConfig,
  BasaltLaunchMode,
  BasaltReasoningEffort,
  ModelLaunchConfig,
} from '@signature-harness/contracts';
import { ValidationError } from '../errors.js';

export const DEFAULT_BASALT_RAM_RESERVE_MIB = 2048;

const BASALT_KV_TYPES = new Set<BasaltKvType>([
  'fp16',
  'int8',
  'nvfp4',
  'k8v4',
  'k8v5',
  'fp8',
  'f32',
]);

const BASALT_REASONING_EFFORTS = new Set<BasaltReasoningEffort>([
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

const RESERVED_MODEL_FLAGS = new Set([
  '--model',
  '--alias',
  '--host',
  '--port',
  '--max-context',
  '--kv',
  '--gpu',
  '--vision',
  '--max-running',
  '--vram-reserve-mib',
  '--ram-reserve-mib',
  '--reasoning-effort',
  '--health-loading',
  '--open',
  '--config',
]);

const RESERVED_CONFIG_FLAGS = new Set([
  '--config',
  '--model',
  '--alias',
  '--host',
  '--port',
  '--health-loading',
  '--open',
]);

export function isBasaltLaunchConfig(config: ModelLaunchConfig): config is BasaltLaunchConfig {
  return config.runtimeType === 'basalt';
}

export function isBasaltVisionEnabled(vision?: string): boolean {
  const normalized = vision?.trim().toLowerCase();
  return Boolean(normalized && normalized !== 'off');
}

export function sanitizeBasaltExtraArgs(
  extraArgs: readonly string[],
  launchMode: BasaltLaunchMode,
): string[] {
  const reserved = launchMode === 'config' ? RESERVED_CONFIG_FLAGS : RESERVED_MODEL_FLAGS;
  const cleaned: string[] = [];
  for (const raw of extraArgs) {
    const token = raw.trim();
    if (!token) continue;
    const flagName = token.split('=')[0].toLowerCase();
    if (reserved.has(flagName)) {
      throw new ValidationError(
        `Extra argument "${flagName}" is managed by Basalt ${launchMode} configuration and cannot be overridden.`,
      );
    }
    cleaned.push(token);
  }
  return cleaned;
}

export function validateBasaltLaunchConfig(config: BasaltLaunchConfig): void {
  if (config.launchMode !== 'model' && config.launchMode !== 'config') {
    throw new ValidationError('Basalt launchMode must be "model" or "config".');
  }

  if (config.launchMode === 'model' && !config.modelPath?.trim()) {
    throw new ValidationError('Basalt .basalt model path is required in model launch mode.');
  }
  if (config.launchMode === 'config' && !config.configPath?.trim()) {
    throw new ValidationError('Basalt config file path is required in config launch mode.');
  }

  if (!Number.isInteger(config.contextWindow) || config.contextWindow < 512 || config.contextWindow > 2_000_000) {
    throw new ValidationError('Context window must be an integer between 512 and 2000000.');
  }
  if (!Number.isInteger(config.maxTokens) || config.maxTokens < 128 || config.maxTokens > 262_144) {
    throw new ValidationError('Max tokens must be an integer between 128 and 262144.');
  }

  if (config.kv !== undefined && !BASALT_KV_TYPES.has(config.kv)) {
    throw new ValidationError(`Unsupported Basalt KV cache type: ${config.kv}`);
  }
  if (config.gpu !== undefined && config.gpu.trim() && !/^(all|\d+(,\d+)*)$/i.test(config.gpu.trim())) {
    throw new ValidationError('Basalt GPU setting must be "all", a GPU index (e.g. "0"), or comma-separated indices.');
  }
  if (config.vision !== undefined && config.vision.trim() && !/^(off|dynamic|cpu|\d+)$/i.test(config.vision.trim())) {
    throw new ValidationError('Basalt vision setting must be "off", "dynamic", "cpu", or a GPU index.');
  }
  if (
    config.maxRunning !== undefined &&
    (!Number.isInteger(config.maxRunning) || config.maxRunning < 1 || config.maxRunning > 64)
  ) {
    throw new ValidationError('Basalt maxRunning must be an integer between 1 and 64.');
  }
  if (
    config.vramReserveMib !== undefined &&
    (!Number.isInteger(config.vramReserveMib) || config.vramReserveMib < 0 || config.vramReserveMib > 65_536)
  ) {
    throw new ValidationError('Basalt vramReserveMib must be an integer between 0 and 65536.');
  }
  if (
    config.ramReserveMib !== undefined &&
    (!Number.isInteger(config.ramReserveMib) || config.ramReserveMib < 0 || config.ramReserveMib > 1_048_576)
  ) {
    throw new ValidationError('Basalt ramReserveMib must be an integer between 0 and 1048576.');
  }
  if (config.reasoningEffort !== undefined && !BASALT_REASONING_EFFORTS.has(config.reasoningEffort)) {
    throw new ValidationError(`Unsupported Basalt reasoningEffort: ${config.reasoningEffort}`);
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

  sanitizeBasaltExtraArgs(config.extraArgs, config.launchMode);
}

/**
 * Builds deterministic, loopback-pinned CLI arguments for `basalt.exe serve`.
 */
export function buildBasaltServerArgs(
  profileId: string,
  config: BasaltLaunchConfig,
  boundPort: number,
): string[] {
  validateBasaltLaunchConfig(config);

  const args: string[] = ['serve'];

  if (config.launchMode === 'config') {
    args.push('--config', path.resolve(config.configPath!.trim()));
  } else {
    const alias = config.alias?.trim() || profileId;
    args.push(
      '--model',
      path.resolve(config.modelPath!.trim()),
      '--alias',
      alias,
      '--max-context',
      String(config.contextWindow),
    );
    if (config.kv) {
      args.push('--kv', config.kv);
    }
    if (config.gpu?.trim()) {
      args.push('--gpu', config.gpu.trim().toLowerCase());
    }
    if (config.vision?.trim()) {
      args.push('--vision', config.vision.trim().toLowerCase());
    }
    if (config.maxRunning !== undefined) {
      args.push('--max-running', String(config.maxRunning));
    }
    if (config.vramReserveMib !== undefined) {
      args.push('--vram-reserve-mib', String(config.vramReserveMib));
    }
    args.push(
      '--ram-reserve-mib',
      String(config.ramReserveMib ?? DEFAULT_BASALT_RAM_RESERVE_MIB),
    );
    if (config.reasoningEffort) {
      args.push('--reasoning-effort', config.reasoningEffort);
    }
  }

  args.push('--host', '127.0.0.1', '--port', String(boundPort), '--health-loading', '503');

  if (config.openBrowser) {
    args.push('--open');
  }

  args.push(...sanitizeBasaltExtraArgs(config.extraArgs, config.launchMode));
  return args;
}
