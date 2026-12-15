import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadServerConfig } from '../../src/config.js';

describe('loadServerConfig', () => {
  const origAgentDir = process.env.SIGNATURE_HARNESS_AGENT_DIR;
  const origDataDir = process.env.SIGNATURE_HARNESS_DATA_DIR;

  afterEach(() => {
    if (origAgentDir === undefined) {
      delete process.env.SIGNATURE_HARNESS_AGENT_DIR;
    } else {
      process.env.SIGNATURE_HARNESS_AGENT_DIR = origAgentDir;
    }

    if (origDataDir === undefined) {
      delete process.env.SIGNATURE_HARNESS_DATA_DIR;
    } else {
      process.env.SIGNATURE_HARNESS_DATA_DIR = origDataDir;
    }
  });

  it('defaults agentDir to ~/.signature-harness and dataDir under <agentDir>/data away from LOCALAPPDATA', () => {
    delete process.env.SIGNATURE_HARNESS_AGENT_DIR;
    delete process.env.SIGNATURE_HARNESS_DATA_DIR;

    const config = loadServerConfig();
    const expectedAgentDir = path.join(os.homedir(), '.signature-harness');
    const expectedDataDir = path.join(expectedAgentDir, 'data');

    expect(config.agentDir).toBe(expectedAgentDir);
    expect(config.dataDir).toBe(expectedDataDir);
    expect(config.dbPath).toBe(path.join(expectedDataDir, 'harness.sqlite3'));
    expect(config.sessionDir).toBe(path.join(expectedDataDir, 'sessions'));
    if (process.env.LOCALAPPDATA) {
      expect(path.resolve(config.dataDir).startsWith(path.resolve(process.env.LOCALAPPDATA))).toBe(
        false,
      );
    }
  });

  it('derives dataDir under custom SIGNATURE_HARNESS_AGENT_DIR unless SIGNATURE_HARNESS_DATA_DIR is set', () => {
    const customAgentDir = path.join(os.tmpdir(), 'custom-sh-agent');
    process.env.SIGNATURE_HARNESS_AGENT_DIR = customAgentDir;
    delete process.env.SIGNATURE_HARNESS_DATA_DIR;

    const derived = loadServerConfig();
    expect(derived.agentDir).toBe(customAgentDir);
    expect(derived.dataDir).toBe(path.join(customAgentDir, 'data'));
    expect(derived.dbPath).toBe(path.join(customAgentDir, 'data', 'harness.sqlite3'));
    expect(derived.sessionDir).toBe(path.join(customAgentDir, 'data', 'sessions'));

    const explicitDataDir = path.join(os.tmpdir(), 'explicit-sh-data');
    process.env.SIGNATURE_HARNESS_DATA_DIR = explicitDataDir;
    const overridden = loadServerConfig();
    expect(overridden.agentDir).toBe(customAgentDir);
    expect(overridden.dataDir).toBe(explicitDataDir);
    expect(overridden.dbPath).toBe(path.join(explicitDataDir, 'harness.sqlite3'));
    expect(overridden.sessionDir).toBe(path.join(explicitDataDir, 'sessions'));
  });
});
