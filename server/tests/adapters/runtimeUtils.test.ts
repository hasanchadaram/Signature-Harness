import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { ModelLogEntry } from '@signature-harness/contracts';
import { describe, expect, it } from 'vitest';
import {
  attachLineStream,
  classifyBuildProbeError,
  MAX_CONFIG_FILE_BYTES,
  MAX_LINE_BUFFER_CHARS,
  readBoundedUtf8File,
} from '../../src/adapters/runtimes/runtimeUtils.js';
import { NotFoundError, ValidationError } from '../../src/core/errors.js';

describe('runtimeUtils', () => {
  it('attachLineStream handles CRLF, CR-only progress updates, and caps oversized lines', async () => {
    const stream = new PassThrough();
    const logs: ModelLogEntry[] = [];
    attachLineStream(stream, 'stdout', (entry) => logs.push(entry));

    const ended = new Promise<void>((resolve) => stream.once('end', resolve));
    stream.write('loading 10%\rloading 50%\r\nready\n');
    const longChunk = 'x'.repeat(MAX_LINE_BUFFER_CHARS + 25);
    stream.write(longChunk);
    stream.end();
    await ended;

    expect(logs.map((l) => l.line)).toEqual([
      'loading 10%',
      'loading 50%',
      'ready',
      'x'.repeat(MAX_LINE_BUFFER_CHARS),
      'x'.repeat(25),
    ]);
  });

  it('readBoundedUtf8File rejects missing, directory, and oversized files while reading valid files', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-runtime-utils-'));
    try {
      await expect(readBoundedUtf8File(path.join(tmpDir, 'missing.json'))).rejects.toThrow(
        NotFoundError,
      );
      await expect(readBoundedUtf8File(tmpDir)).rejects.toThrow(ValidationError);

      const smallPath = path.join(tmpDir, 'small.json');
      await fs.writeFile(smallPath, '{"ok":true}', 'utf8');
      const read = await readBoundedUtf8File(smallPath);
      expect(read.resolvedPath).toBe(path.resolve(smallPath));
      expect(read.content).toBe('{"ok":true}');

      const bigPath = path.join(tmpDir, 'big.bin');
      await fs.writeFile(bigPath, Buffer.alloc(MAX_CONFIG_FILE_BYTES + 1, 0x61));
      await expect(readBoundedUtf8File(bigPath)).rejects.toThrow(ValidationError);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('classifyBuildProbeError distinguishes non-zero exit codes from spawn/timeout failures', () => {
    const nonZeroExit = Object.assign(new Error('Command failed'), {
      code: 1,
      stdout: 'basalt 0.7.3\n',
      stderr: '',
    });
    expect(classifyBuildProbeError(nonZeroExit, 'C:/AI/basalt.exe')).toEqual({
      valid: true,
      detectedVersion: 'basalt 0.7.3',
    });

    const spawnErr = Object.assign(new Error('spawn EACCES'), { code: 'EACCES' });
    expect(classifyBuildProbeError(spawnErr, 'C:/AI/basalt.exe')).toMatchObject({
      valid: false,
    });

    const timedOut = Object.assign(new Error('Timed out'), { killed: true, signal: 'SIGTERM' });
    expect(classifyBuildProbeError(timedOut, 'C:/AI/basalt.exe')).toMatchObject({
      valid: false,
    });
  });
});
