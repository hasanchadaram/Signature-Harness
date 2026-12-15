import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerConfig } from './core/extensions/contracts.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..');

function defaultDataDir(): string {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
  return process.env.SIGNATURE_HARNESS_DATA_DIR?.trim() || path.join(localAppData, 'Signature Harness');
}

function resolveAllowedHosts(): string[] {
  const hosts = ['localhost', '127.0.0.1'];
  const raw = process.env.SIGNATURE_HARNESS_ALLOWED_HOSTS || '';
  for (const entry of raw.split(',')) {
    const clean = entry.trim().toLowerCase();
    if (clean && !hosts.includes(clean)) {
      hosts.push(clean);
    }
  }
  return hosts;
}

function discoverDefaultSearchDirs(): string[] {
  const envRaw = process.env.SIGNATURE_HARNESS_SCAN_DIRS?.trim();
  if (envRaw) {
    return envRaw
      .split(path.delimiter)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const candidates = [
    path.dirname(REPO_ROOT),
    path.join(REPO_ROOT, 'models'),
    'C:\\AI\\llama-cuda',
    'C:\\AI\\llama - PrismML',
    'C:\\AI\\basalt',
    'C:\\AI\\Signature-Harness\\models',
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of candidates) {
    const resolved = path.resolve(dir);
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.statSync(resolved).isDirectory()) {
        out.push(resolved);
      }
    } catch {
      // Ignore missing directories.
    }
  }
  return out;
}

export function loadServerConfig(overrides?: Partial<ServerConfig>): ServerConfig {
  const dataDir = overrides?.dataDir ?? defaultDataDir();
  const port = overrides?.port ?? Number.parseInt(process.env.SIGNATURE_HARNESS_PORT || '8765', 10);
  const host = overrides?.host ?? process.env.SIGNATURE_HARNESS_HOST?.trim() ?? '127.0.0.1';
  const agentDir =
    overrides?.agentDir ??
    process.env.SIGNATURE_HARNESS_AGENT_DIR?.trim() ??
    path.join(os.homedir(), '.signature-harness');

  return {
    port,
    host,
    allowedHosts: overrides?.allowedHosts ?? resolveAllowedHosts(),
    dataDir,
    dbPath: overrides?.dbPath ?? path.join(dataDir, 'harness.sqlite3'),
    sessionDir: overrides?.sessionDir ?? path.join(dataDir, 'sessions'),
    agentDir,
    defaultWorkspace:
      overrides?.defaultWorkspace ??
      process.env.SIGNATURE_HARNESS_WORKSPACE?.trim() ??
      REPO_ROOT,
    webDistDir: overrides?.webDistDir ?? path.join(REPO_ROOT, 'web', 'dist'),
    defaultSearchDirs: overrides?.defaultSearchDirs ?? discoverDefaultSearchDirs(),
  };
}
