import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import type { BuildProbeResult, RuntimeLoadHooks } from '../../core/extensions/contracts.js';

export const MAX_LINE_BUFFER_CHARS = 16_384;
export const MAX_CONFIG_FILE_BYTES = 1_048_576;

export async function allocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate loopback port.'));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

export function attachLineStream(
  stream: NodeJS.ReadableStream | null,
  streamName: 'stdout' | 'stderr',
  onLog: RuntimeLoadHooks['onLog'],
): void {
  if (!stream) return;
  let buffer = '';

  const emitLine = (rawLine: string) => {
    const line = rawLine.trimEnd();
    if (line) {
      onLog({ timestamp: new Date().toISOString(), stream: streamName, line });
    }
  };

  stream.on('data', (chunk: Buffer | string) => {
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');

    while (buffer.length > 0) {
      const nlIdx = buffer.indexOf('\n');
      const crIdx = buffer.indexOf('\r');
      let sepIdx = -1;
      if (nlIdx !== -1 && crIdx !== -1) {
        sepIdx = Math.min(nlIdx, crIdx);
      } else {
        sepIdx = nlIdx !== -1 ? nlIdx : crIdx;
      }

      if (sepIdx !== -1) {
        const line = buffer.slice(0, sepIdx);
        const skip = buffer[sepIdx] === '\r' && buffer[sepIdx + 1] === '\n' ? 2 : 1;
        buffer = buffer.slice(sepIdx + skip);
        emitLine(line);
        continue;
      }

      if (buffer.length > MAX_LINE_BUFFER_CHARS) {
        emitLine(buffer.slice(0, MAX_LINE_BUFFER_CHARS));
        buffer = buffer.slice(MAX_LINE_BUFFER_CHARS);
        continue;
      }

      break;
    }
  });

  stream.on('end', () => {
    emitLine(buffer);
    buffer = '';
  });
}

/**
 * Reads a UTF-8 text/config file after checking that it exists, is a regular file,
 * and does not exceed `maxBytes` (preventing OOM on accidental binary/model paths).
 */
export async function readBoundedUtf8File(
  filePath: string,
  maxBytes = MAX_CONFIG_FILE_BYTES,
): Promise<{ resolvedPath: string; content: string }> {
  const trimmed = filePath.trim();
  if (!trimmed) {
    throw new ValidationError('File path is required.');
  }
  const resolvedPath = path.resolve(trimmed);
  let stat;
  try {
    stat = await fs.stat(resolvedPath);
  } catch {
    throw new NotFoundError(`File not found: ${resolvedPath}`);
  }
  if (!stat.isFile()) {
    throw new ValidationError(`Path "${resolvedPath}" is not a file.`);
  }
  if (stat.size > maxBytes) {
    throw new ValidationError(
      `File "${resolvedPath}" exceeds the maximum allowed size (${maxBytes} bytes).`,
    );
  }
  const content = await fs.readFile(resolvedPath, 'utf8');
  return { resolvedPath, content };
}

/**
 * Distinguishes binaries that launched and exited non-zero on `--version` (allowed)
 * from spawn/permission/timeout errors where the binary could not execute (rejected).
 */
export function classifyBuildProbeError(err: unknown, executablePath: string): BuildProbeResult {
  const rec =
    err && typeof err === 'object'
      ? (err as {
          code?: unknown;
          killed?: unknown;
          signal?: unknown;
          stdout?: unknown;
          stderr?: unknown;
          message?: unknown;
        })
      : null;

  if (rec?.killed === true || (typeof rec?.signal === 'string' && rec.signal.length > 0)) {
    const reason =
      typeof rec.signal === 'string' && rec.signal.length > 0
        ? `signal ${rec.signal}`
        : 'timed out';
    return {
      valid: false,
      error: `Executable probe failed (${reason}): ${executablePath}`,
    };
  }

  if (typeof rec?.code === 'number') {
    const stdout = typeof rec.stdout === 'string' ? rec.stdout : '';
    const stderr = typeof rec.stderr === 'string' ? rec.stderr : '';
    const firstLine = `${stdout}\n${stderr}`
      .trim()
      .split(/\r?\n/)
      .find((l) => l.trim())
      ?.trim();
    return {
      valid: true,
      detectedVersion: firstLine || `probe note: exited with code ${rec.code}`,
    };
  }

  const msg = err instanceof Error ? err.message : String(err);
  return {
    valid: false,
    error: `Executable failed to launch: ${msg.slice(0, 160)}`,
  };
}
