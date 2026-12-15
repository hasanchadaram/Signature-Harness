import { describe, expect, it, vi } from 'vitest';
import { ApiModelsAdapter } from '@/adapters/api/apiModelsAdapter';
import { HttpClient } from '@/adapters/transport/httpClient';
import { WorkbenchWsClient } from '@/adapters/transport/wsClient';
import type { ActiveModelStatus, ModelLogEntry } from '@/core/domain/models';
import { FakeWebSocket } from '../fakes/fakeWebSocket';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApiModelsAdapter', () => {
  it('calls REST endpoints for builds, profiles, scan, load/unload, and handles WS pushes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/v1/builds' && method === 'GET') return jsonResponse([]);
      if (url === '/api/v1/models/profiles' && method === 'GET') return jsonResponse([]);
      if (url === '/api/v1/models/status' && method === 'GET') {
        return jsonResponse({ status: { state: 'unloaded', generation: 0 }, logs: [] });
      }
      if (url === '/api/v1/models/load' && method === 'POST') {
        return jsonResponse({ state: 'loaded', profileId: 'p-1', profileName: 'Qwen', generation: 1 });
      }
      if (url === '/api/v1/models/unload' && method === 'POST') {
        return jsonResponse({ state: 'unloaded', generation: 2 });
      }
      if (url === '/api/v1/models/basalt/inspect-config' && method === 'POST') {
        return jsonResponse({
          configPath: 'C:/AI/basalt/basalt_config.json',
          version: 2,
          port: 8080,
          models: [{ alias: 'qwen4', modelPath: 'C:/AI/Qwen4.basalt', contextWindow: 128768 }],
        });
      }
      return jsonResponse({}, 200);
    });

    const socket = new FakeWebSocket();
    const adapter = new ApiModelsAdapter(
      new HttpClient('/api/v1', fetchMock),
      new WorkbenchWsClient('ws://localhost/ws', () => socket),
    );

    const seenStatus: ActiveModelStatus[] = [];
    const seenLogs: ModelLogEntry[] = [];
    const unsubStatus = adapter.subscribeStatus((s) => seenStatus.push(s));
    const unsubLogs = adapter.subscribeLogs((l) => seenLogs.push(l));

    socket.emitOpen();
    await Promise.resolve();
    expect(socket.sentMessages.map((m) => JSON.parse(m))).toEqual([
      { type: 'models.subscribe' },
      { type: 'models.subscribe_logs' },
    ]);

    socket.emitMessage({
      type: 'models.log',
      entry: { timestamp: '2026-12-13T00:00:00Z', stream: 'stdout', line: 'server listening' },
    });
    expect(seenLogs).toHaveLength(1);

    await adapter.loadProfile('p-1');
    await adapter.unloadActive();
    const inspected = await adapter.inspectBasaltConfig('C:/AI/basalt/basalt_config.json');
    expect(inspected.models[0].alias).toBe('qwen4');
    expect(seenStatus.map((s) => s.state)).toEqual(['loaded', 'unloaded']);

    unsubLogs();
    await Promise.resolve();
    expect(socket.sentMessages.some((m) => m.includes('"type":"models.unsubscribe_logs"'))).toBe(true);
    unsubStatus();
  });
});
