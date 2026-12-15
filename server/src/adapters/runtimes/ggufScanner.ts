import fs from 'node:fs/promises';
import path from 'node:path';
import type { ModelScanResult, ScannedBasaltArtifact, ScannedBuild } from '@signature-harness/contracts';
import { classifyAndCollapseGgufFiles, type GgufFileEntry } from '../../core/domain/ggufCollapse.js';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import type { ModelDirectoryScannerPort } from '../../core/ports/runtimePort.js';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.venv',
  '.tts-venv',
  '.comfy-runtime',
  '__pycache__',
  'dist',
  'docs',
  'tests',
  '.github',
]);

const LLAMA_EXE_NAME = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const BASALT_EXE_NAME = process.platform === 'win32' ? 'basalt.exe' : 'basalt';

function isBasaltConfigFilename(lowerName: string): boolean {
  if (!lowerName.endsWith('.json')) return false;
  if (
    lowerName.includes('.totals') ||
    lowerName.endsWith('.schema.json') ||
    lowerName.endsWith('.prev.json')
  ) {
    return false;
  }
  if (lowerName === 'basalt_config.json') return true;
  return /^basalt([._-].*)?config.*\.json$/.test(lowerName);
}

export class FilesystemModelScanner implements ModelDirectoryScannerPort {
  private readonly maxDepth: number;

  constructor(maxDepth = 4) {
    this.maxDepth = maxDepth;
  }

  async scanDirectory(
    rawDirectory: string,
    registeredBuildPaths: ReadonlySet<string>,
  ): Promise<ModelScanResult> {
    const trimmed = rawDirectory.trim();
    if (!trimmed) {
      throw new ValidationError('Scan directory path is required.');
    }
    const rootDir = path.resolve(trimmed);

    let stat;
    try {
      stat = await fs.stat(rootDir);
    } catch {
      throw new NotFoundError(`Directory "${rootDir}" does not exist.`);
    }
    if (!stat.isDirectory()) {
      throw new ValidationError(`Path "${rootDir}" is not a directory.`);
    }

    const builds: ScannedBuild[] = [];
    const ggufEntries: GgufFileEntry[] = [];
    const basaltArtifacts: ScannedBasaltArtifact[] = [];

    const normalizedRegistered = new Set(
      Array.from(registeredBuildPaths, (p) => path.resolve(p).toLowerCase()),
    );

    const walk = async (currentDir: string, depth: number): Promise<void> => {
      if (depth > this.maxDepth) return;
      let entries;
      try {
        entries = await fs.readdir(currentDir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) {
            await walk(fullPath, depth + 1);
          }
          continue;
        }
        if (!entry.isFile()) continue;

        const lower = entry.name.toLowerCase();
        if (lower === LLAMA_EXE_NAME || lower === 'llama-server.exe') {
          const resolved = path.resolve(fullPath);
          const parentName = path.basename(path.dirname(resolved)) || 'llama.cpp';
          builds.push({
            name: parentName,
            runtimeType: 'llama-cpp',
            executablePath: resolved,
            alreadyRegistered: normalizedRegistered.has(resolved.toLowerCase()),
          });
        } else if (lower === BASALT_EXE_NAME || lower === 'basalt.exe') {
          const resolved = path.resolve(fullPath);
          const parentDir = path.dirname(resolved);
          const parentName = path.basename(parentDir);
          const displayName =
            parentName.toLowerCase() === 'bin'
              ? path.basename(path.dirname(parentDir)) || 'basalt'
              : parentName || 'basalt';
          builds.push({
            name: displayName,
            runtimeType: 'basalt',
            executablePath: resolved,
            alreadyRegistered: normalizedRegistered.has(resolved.toLowerCase()),
          });
        } else if (lower.endsWith('.gguf')) {
          try {
            const fileStat = await fs.stat(fullPath);
            ggufEntries.push({ fullPath, sizeBytes: fileStat.size });
          } catch {
            // Skip unreadable files.
          }
        } else if (lower.endsWith('.basalt')) {
          try {
            const fileStat = await fs.stat(fullPath);
            basaltArtifacts.push({
              name: entry.name.replace(/\.basalt$/i, ''),
              path: path.resolve(fullPath),
              kind: 'model',
              totalBytes: fileStat.size,
            });
          } catch {
            // Skip unreadable files.
          }
        } else if (isBasaltConfigFilename(lower)) {
          try {
            const fileStat = await fs.stat(fullPath);
            basaltArtifacts.push({
              name: entry.name,
              path: path.resolve(fullPath),
              kind: 'config',
              totalBytes: fileStat.size,
            });
          } catch {
            // Skip unreadable files.
          }
        }
      }
    };

    await walk(rootDir, 0);

    builds.sort((a, b) => a.name.localeCompare(b.name));
    basaltArtifacts.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'model' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return {
      directory: rootDir,
      builds,
      ggufs: classifyAndCollapseGgufFiles(ggufEntries),
      basaltArtifacts,
    };
  }
}
