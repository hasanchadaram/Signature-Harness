import path from 'node:path';
import type { BasaltConfigInspection, BasaltConfigModelSummary } from '@signature-harness/contracts';
import { ValidationError } from '../errors.js';

/**
 * Strips `//` line comments outside double-quoted JSON strings.
 */
export function stripJsonLineComments(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '/' && raw[i + 1] === '/') {
      i += 2;
      while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') {
        i += 1;
      }
      if (i < raw.length) {
        out += raw[i];
      }
      continue;
    }

    out += ch;
  }

  return out;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readOptionalString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function readOptionalInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  return undefined;
}

/**
 * Parses a Basalt v2 `basalt_config.json` file (supporting `//` comments outside strings)
 * and resolves relative model paths against the config file's directory.
 */
export function parseBasaltConfigJson(raw: string, configPath: string): BasaltConfigInspection {
  const resolvedConfigPath = path.resolve(configPath);
  const configDir = path.dirname(resolvedConfigPath);

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonLineComments(raw));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON';
    throw new ValidationError(`Invalid Basalt config JSON: ${msg}`);
  }

  const root = asRecord(parsed);
  if (!root) {
    throw new ValidationError('Basalt config must be a JSON object.');
  }
  if (root.version !== 2) {
    throw new ValidationError('Basalt config must specify "version": 2.');
  }
  if (!Array.isArray(root.models) || root.models.length === 0) {
    throw new ValidationError('Basalt config must include a non-empty "models" array.');
  }

  const engineDefaults = asRecord(root.engine) ?? {};
  const serverBlock = asRecord(root.server) ?? {};

  const models: BasaltConfigModelSummary[] = root.models.map((rawEntry, index) => {
    const entry = asRecord(rawEntry);
    if (!entry) {
      throw new ValidationError(`Basalt config models[${index}] must be an object.`);
    }
    const rawModel = typeof entry.model === 'string' ? entry.model.trim() : '';
    if (!rawModel) {
      throw new ValidationError(`Basalt config models[${index}].model is required.`);
    }

    const modelPath = path.isAbsolute(rawModel)
      ? path.normalize(rawModel)
      : path.resolve(configDir, rawModel);
    const aliasRaw = typeof entry.alias === 'string' ? entry.alias.trim() : '';
    const alias = aliasRaw || path.basename(modelPath, path.extname(modelPath));

    const contextWindow = readOptionalInt(entry['max-context'] ?? engineDefaults['max-context']);
    const kv = readOptionalString(entry.kv ?? engineDefaults.kv);
    const gpu = readOptionalString(entry.gpu ?? engineDefaults.gpu);
    const vision = readOptionalString(entry.vision ?? engineDefaults.vision);
    const maxRunning = readOptionalInt(entry['max-running'] ?? engineDefaults['max-running']);
    const vramReserveMib = readOptionalInt(
      entry['vram-reserve-mib'] ?? engineDefaults['vram-reserve-mib'],
    );
    const ramReserveMib = readOptionalInt(
      entry['ram-reserve-mib'] ?? engineDefaults['ram-reserve-mib'],
    );
    const reasoningEffort = readOptionalString(
      entry['reasoning-effort'] ?? engineDefaults['reasoning-effort'],
    );

    return {
      alias,
      modelPath,
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(kv !== undefined ? { kv } : {}),
      ...(gpu !== undefined ? { gpu } : {}),
      ...(vision !== undefined ? { vision } : {}),
      ...(maxRunning !== undefined ? { maxRunning } : {}),
      ...(vramReserveMib !== undefined ? { vramReserveMib } : {}),
      ...(ramReserveMib !== undefined ? { ramReserveMib } : {}),
      ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
    };
  });

  const port = readOptionalInt(serverBlock.port);
  const host = readOptionalString(serverBlock.host);
  const openBrowser = typeof serverBlock.open === 'boolean' ? serverBlock.open : undefined;

  return {
    configPath: resolvedConfigPath,
    version: 2,
    ...(port !== undefined ? { port } : {}),
    ...(host !== undefined ? { host } : {}),
    ...(openBrowser !== undefined ? { openBrowser } : {}),
    models,
  };
}
