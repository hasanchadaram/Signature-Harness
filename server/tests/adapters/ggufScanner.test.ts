import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FilesystemModelScanner } from '../../src/adapters/runtimes/ggufScanner.js';

describe('FilesystemModelScanner', () => {
  it('discovers llama-server.exe, basalt.exe, GGUFs, .basalt packs, and basalt configs while skipping totals/docs', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-scan-test-'));
    try {
      await fs.mkdir(path.join(tmpDir, 'llama-b12627'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'basalt', 'bin'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'basalt', 'docs'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'models'), { recursive: true });

      const llamaExe = path.join(tmpDir, 'llama-b12627', 'llama-server.exe');
      const basaltExe = path.join(tmpDir, 'basalt', 'bin', 'basalt.exe');
      await fs.writeFile(llamaExe, 'exe', 'utf8');
      await fs.writeFile(basaltExe, 'exe', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'basalt', 'basalt_config.json'), '{}', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'basalt', 'basalt-custom-config.json'), '{}', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'basalt', 'basalt_state.json'), '{}', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'basalt', 'basalt_backup.json'), '{}', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'basalt', 'basalt_config.totals.json'), '{}', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'basalt', 'docs', 'basalt_config.schema.json'), '{}', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'models', 'Qwen4-35B.basalt'), 'pack', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'models', 'Qwen3.8.gguf'), 'gguf', 'utf8');

      const scanner = new FilesystemModelScanner(4);
      const result = await scanner.scanDirectory(tmpDir, new Set([llamaExe]));

      expect(result.builds).toEqual([
        {
          name: 'basalt',
          runtimeType: 'basalt',
          executablePath: path.resolve(basaltExe),
          alreadyRegistered: false,
        },
        {
          name: 'llama-b12627',
          runtimeType: 'llama-cpp',
          executablePath: path.resolve(llamaExe),
          alreadyRegistered: true,
        },
      ]);
      expect(result.ggufs).toHaveLength(1);
      expect(result.ggufs[0].name).toBe('Qwen3.8');
      expect(result.basaltArtifacts.map((a) => ({ name: a.name, kind: a.kind }))).toEqual([
        { name: 'Qwen4-35B', kind: 'model' },
        { name: 'basalt_config.json', kind: 'config' },
        { name: 'basalt-custom-config.json', kind: 'config' },
      ]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
