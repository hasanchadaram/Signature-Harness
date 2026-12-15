import { describe, expect, it } from 'vitest';
import { SqliteChatStore } from '../../src/adapters/storage/sqliteChatStore.js';
import { openDatabase } from '../../src/adapters/storage/sqliteDb.js';
import { SqliteModelStore } from '../../src/adapters/storage/sqliteModelStore.js';
import { ConflictError } from '../../src/core/errors.js';

describe('SQLite stores (node:sqlite)', () => {
  it('runs v1 migrations, enforces build FK protection, and persists chats/messages in order', () => {
    const db = openDatabase(':memory:');
    const modelStore = new SqliteModelStore(db);
    const chatStore = new SqliteChatStore(db);

    const build = modelStore.createBuild('b-1', {
      name: 'cuda-13.5',
      executablePath: 'C:/AI/llama-cuda/llama-server.exe',
      detectedVersion: 'b12627',
    });
    expect(modelStore.listBuilds()).toHaveLength(1);

    const profile = modelStore.createProfile('p-1', {
      name: 'Qwen 64k',
      buildId: build.id,
      ggufPath: 'C:/AI/models/qwen.gguf',
      config: {
        contextWindow: 65536,
        maxTokens: 16384,
        reasoning: true,
        gpuLayers: -1,
        flashAttn: true,
        cacheTypeK: 'q8_0',
        cacheTypeV: 'q8_0',
        parallelSlots: 1,
        portMode: 'auto',
        extraArgs: [],
      },
    });
    expect(modelStore.listProfiles()).toHaveLength(1);
    expect(() => modelStore.deleteBuild(build.id)).toThrow(ConflictError);

    expect(modelStore.deleteProfile(profile.id)).toBe(true);
    expect(modelStore.deleteBuild(build.id)).toBe(true);

    const chat = chatStore.createChat({
      id: 'c-1',
      title: 'Test Thread',
      workspacePath: 'C:/AI/repo',
      thinkingLevel: 'low',
    });
    chatStore.appendMessage(chat.id, {
      id: 'm-1',
      role: 'user',
      content: 'Hello',
      createdAt: '2026-12-13T10:00:00Z',
    });
    chatStore.appendMessage(chat.id, {
      id: 'm-2',
      role: 'assistant',
      content: '',
      status: 'streaming',
      createdAt: '2026-12-13T10:00:01Z',
    });
    chatStore.updateMessage(chat.id, {
      id: 'm-2',
      role: 'assistant',
      content: 'Done!',
      status: 'completed',
      steps: [{ id: 's-1', kind: 'thinking', label: 'Think', status: 'completed' }],
      blocks: [
        { id: 'trace-1', type: 'trace', steps: [{ id: 's-1', kind: 'thinking', label: 'Think', status: 'completed' }] },
        { id: 'text-1', type: 'text', content: 'Intermediate note.' },
        { id: 'text-2', type: 'text', content: 'Done!' },
      ],
      createdAt: '2026-12-13T10:00:01Z',
    });

    // Legacy row without blocks_json continues to load cleanly
    chatStore.appendMessage(chat.id, {
      id: 'm-3',
      role: 'assistant',
      content: 'Legacy reply',
      status: 'completed',
      steps: [{ id: 's-legacy', kind: 'tool_call', label: 'read', toolName: 'read', status: 'completed' }],
      createdAt: '2026-12-13T10:00:02Z',
    });

    const loaded = chatStore.getChat(chat.id);
    expect(loaded?.messages.map((m) => m.content)).toEqual(['Hello', 'Done!', 'Legacy reply']);
    expect(loaded?.messages[1].steps?.[0].label).toBe('Think');
    expect(loaded?.messages[1].blocks).toHaveLength(3);
    expect(loaded?.messages[1].blocks?.[1]).toEqual({
      id: 'text-1',
      type: 'text',
      content: 'Intermediate note.',
    });
    expect(loaded?.messages[2].blocks).toBeUndefined();
    expect(loaded?.messages[2].steps?.[0].id).toBe('s-legacy');
    db.close();
  });
});
