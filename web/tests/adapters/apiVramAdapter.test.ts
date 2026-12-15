import { describe, expect, it, vi } from 'vitest';
import { ApiVramAdapter } from '@/adapters/api/apiVramAdapter';
import { ApiError, HttpClient } from '@/adapters/transport/httpClient';
import { WorkbenchWsClient } from '@/adapters/transport/wsClient';
import type { VramSnapshot } from '@/core/domain/vram';
import { FakeWebSocket } from '../fakes/fakeWebSocket';

const emptySnapshot: VramSnapshot = {
  device: {
    name: 'NVIDIA GeForce RTX 4090',
    totalMib: 24_576,
    usedMib: 0,
    reservedMib: 1_000,
    freeMib: 23_576,
  },
  models: [],
  updatedAt: '2026-12-13T00:00:00Z',
};

describe('ApiVramAdapter', () => {
  it('fetches snapshot, subscribes to WS vram.snapshot pushes, and posts unload actions', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/v1/vram' && method === 'GET') {
        return new Response(JSON.stringify(emptySnapshot), { status: 200 });
      }
      if (url === '/api/v1/vram/unload' && method === 'POST') {
        return new Response(JSON.stringify({ detail: 'Model is busy.' }), { status: 409 });
      }
      if (url === '/api/v1/vram/unload-idle' && method === 'POST') {
        return new Response(JSON.stringify(emptySnapshot), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    const socket = new FakeWebSocket();
    const adapter = new ApiVramAdapter(
      new HttpClient('/api/v1', fetchMock),
      new WorkbenchWsClient('ws://localhost/ws', () => socket),
    );

    const listener = vi.fn();
    const unsubscribe = adapter.subscribe(listener);
    socket.emitOpen();
    await Promise.resolve();

    expect(JSON.parse(socket.sentMessages[0])).toEqual({ type: 'vram.subscribe' });
    socket.emitMessage({ type: 'vram.snapshot', snapshot: emptySnapshot });
    expect(listener).toHaveBeenCalledWith(emptySnapshot);

    const fetched = await adapter.getSnapshot();
    expect(fetched.device?.name).toBe('NVIDIA GeForce RTX 4090');

    await expect(adapter.unloadModel('busy-1')).rejects.toBeInstanceOf(ApiError);
    await expect(adapter.unloadModel('busy-1')).rejects.toThrow(/Model is busy/i);

    const cleared = await adapter.unloadAllIdle();
    expect(cleared.models).toEqual([]);
    unsubscribe();
  });
});
