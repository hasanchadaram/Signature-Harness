import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChatStreamEvent } from '@signature-harness/contracts';
import {
  type AssistantMessage,
  createAssistantMessageEventStream,
  type ToolCall,
} from '@signature-harness/ai';
import { afterEach, describe, expect, it } from 'vitest';
import { InProcessEnginePool } from '../../../src/adapters/engine/inProcessEnginePool.js';
import type { EngineStreamSimpleFn } from '../../../src/adapters/engine/inProcessEngineSession.js';
import type { ServerConfig } from '../../../src/core/extensions/contracts.js';
import type { EngineModelDescriptor } from '../../../src/core/ports/inferenceSchedulerPort.js';

const tempDirs: string[] = [];

function makeTempConfig(): {
  config: ServerConfig;
  rootDir: string;
  workspaceDir: string;
} {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-engine-pool-'));
  tempDirs.push(rootDir);
  const dataDir = path.join(rootDir, 'data');
  const agentDir = path.join(rootDir, 'agent');
  const sessionDir = path.join(rootDir, 'sessions');
  const workspaceDir = path.join(rootDir, 'workspace');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });

  const config: ServerConfig = {
    port: 0,
    host: '127.0.0.1',
    allowedHosts: ['127.0.0.1', 'localhost'],
    dataDir,
    dbPath: ':memory:',
    agentDir,
    sessionDir,
    defaultWorkspace: workspaceDir,
    webDistDir: path.join(rootDir, 'web-dist'),
    defaultSearchDirs: [],
  };
  return { config, rootDir, workspaceDir };
}

function makeModel(overrides: Partial<EngineModelDescriptor> = {}): EngineModelDescriptor {
  return {
    id: 'local-model-1',
    name: 'Local Model 1',
    api: 'openai-completions',
    provider: 'signature-local',
    baseUrl: 'http://127.0.0.1:18083/v1',
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 32_768,
    maxTokens: 4_096,
    ...overrides,
  };
}

function createAssistantMsg(
  modelId: string,
  content: AssistantMessage['content'],
  stopReason: AssistantMessage['stopReason'],
): AssistantMessage {
  return {
    role: 'assistant',
    content,
    api: 'openai-completions',
    provider: 'signature-local',
    model: modelId,
    usage: {
      input: 120,
      output: 24,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 144,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    timestamp: Date.now(),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('InProcessEnginePool + InProcessEngineSession', () => {
  it('reports runtime info, executes tools scoped to explicit cwd, persists JSONL history, and never creates models.json', async () => {
    const { config, workspaceDir } = makeTempConfig();
    const targetFile = path.join(workspaceDir, 'hello.txt');
    fs.writeFileSync(targetFile, 'signature-harness-0.1.0\n', 'utf8');

    const observedModels: string[] = [];
    const seenToolResults: string[] = [];
    let callNum = 0;

    const fakeStream: EngineStreamSimpleFn = (model, context) => {
      observedModels.push(`${model.id}@${model.baseUrl}`);
      const stream = createAssistantMessageEventStream();
      callNum += 1;

      if (callNum === 1) {
        const toolCall: ToolCall = {
          type: 'toolCall',
          id: 'tc-read-1',
          name: 'read',
          arguments: { path: 'hello.txt' },
        };
        const msg = createAssistantMsg(model.id, [toolCall], 'toolUse');
        queueMicrotask(() => {
          stream.push({ type: 'start', partial: msg });
          stream.push({ type: 'toolcall_end', contentIndex: 0, toolCall, partial: msg });
          stream.push({ type: 'done', reason: 'toolUse', message: msg });
          stream.end();
        });
      } else {
        const toolResultMsg = [...context.messages]
          .reverse()
          .find((m) => m.role === 'toolResult');
        if (toolResultMsg && toolResultMsg.role === 'toolResult') {
          const txt = toolResultMsg.content
            .filter((c) => c.type === 'text')
            .map((c) => c.text)
            .join('\n');
          seenToolResults.push(txt);
        }

        const msg = createAssistantMsg(
          model.id,
          [{ type: 'text', text: 'Read file successfully.' }],
          'stop',
        );
        queueMicrotask(() => {
          stream.push({ type: 'start', partial: msg });
          stream.push({
            type: 'text_delta',
            contentIndex: 0,
            delta: 'Read file successfully.',
            partial: msg,
          });
          stream.push({ type: 'done', reason: 'stop', message: msg });
          stream.end();
        });
      }

      return stream;
    };

    const pool = new InProcessEnginePool({
      config,
      streamSimple: fakeStream,
      includeBuiltinExtensions: false,
    });

    try {
      const info = await pool.getRuntimeInfo();
      expect(info).toMatchObject({
        available: true,
        version: '0.1.0',
        executable: 'in-process',
        agentDir: config.agentDir,
        sessionDir: config.sessionDir,
      });

      const cwdBefore = process.cwd();
      const session = await pool.acquire({ chatId: 'chat-1', cwd: workspaceDir });
      expect(process.cwd()).toBe(cwdBefore);

      const events: ChatStreamEvent[] = [];
      await session.syncModel(makeModel(), 'low');
      const turn = await session.runTurn({
        messageId: 'msg-1',
        content: 'Read hello.txt',
        contextWindow: 32_768,
        onEvent: (ev) => events.push(ev),
      });

      expect(turn.text).toBe('Read file successfully.');
      expect(turn.error).toBeNull();
      expect(turn.aborted).toBe(false);
      expect(seenToolResults[0]).toContain('signature-harness-0.1.0');
      expect(
        events.some(
          (e) =>
            e.type === 'step_updated' &&
            e.step.toolName === 'read' &&
            e.step.status === 'completed' &&
            !e.step.isError,
        ),
      ).toBe(true);

      const sessionFile = session.sessionFile;
      expect(sessionFile).toBeTruthy();
      expect(sessionFile!.startsWith(config.sessionDir)).toBe(true);
      expect(fs.existsSync(sessionFile!)).toBe(true);

      // Hot-swap active model via syncModel without touching agentDir/models.json
      await session.syncModel(
        makeModel({
          id: 'basalt-qwen4',
          baseUrl: 'http://127.0.0.1:8080/v1',
          reasoning: true,
        }),
        'medium',
      );
      await session.runTurn({
        messageId: 'msg-2',
        content: 'Confirm swap',
        contextWindow: 32_768,
        onEvent: () => {},
      });
      expect(observedModels).toEqual([
        'local-model-1@http://127.0.0.1:18083/v1',
        'local-model-1@http://127.0.0.1:18083/v1',
        'basalt-qwen4@http://127.0.0.1:8080/v1',
      ]);
      expect(fs.existsSync(path.join(config.agentDir, 'models.json'))).toBe(false);

      // Release chat and re-acquire using the persisted JSONL sessionFile
      await pool.releaseChat('chat-1');
      const reloaded = await pool.acquire({
        chatId: 'chat-1',
        cwd: workspaceDir,
        sessionFile,
      });
      await reloaded.syncModel(makeModel(), 'low');
      expect(reloaded.sessionFile).toBe(sessionFile);
      expect(reloaded.getContextUsage()).not.toBeNull();
    } finally {
      await pool.disposeAll();
    }
  });

  it('wires ExtensionUIContext confirm prompts and isolates throwing extension handlers', async () => {
    const { config, rootDir, workspaceDir } = makeTempConfig();
    const extPath = path.join(rootDir, 'test-ext.ts');
    const engineTypesEntry = path.resolve(process.cwd(), '../packages/engine/dist/index.js');

    // Extension requests confirm on before_agent_start for prompt matching "ask", and throws on "boom"
    fs.writeFileSync(
      extPath,
      [
        `export default function (pi) {`,
        `  pi.on("before_agent_start", async (event, ctx) => {`,
        `    if (event.prompt === "ask") {`,
        `      const ok = await ctx.ui.confirm("Apply change?", "Proceed with edit");`,
        `      return { systemPrompt: event.systemPrompt + "\\nCONFIRM=" + String(ok) };`,
        `    }`,
        `    if (event.prompt === "boom") {`,
        `      throw new Error("Simulated extension failure");`,
        `    }`,
        `  });`,
        `}`,
        `// ref: ${JSON.stringify(engineTypesEntry)}`,
      ].join('\n'),
      'utf8',
    );

    const seenSystemPrompts: string[] = [];
    const fakeStream: EngineStreamSimpleFn = (model, context) => {
      const sysMsg = context.messages.find((m) => m.role === 'system');
      const sysText =
        sysMsg && 'content' in sysMsg && typeof sysMsg.content === 'string' ? sysMsg.content : '';
      seenSystemPrompts.push(sysText);
      const stream = createAssistantMessageEventStream();
      const msg = createAssistantMsg(model.id, [{ type: 'text', text: 'Done.' }], 'stop');
      queueMicrotask(() => {
        stream.push({ type: 'start', partial: msg });
        stream.push({ type: 'done', reason: 'stop', message: msg });
        stream.end();
      });
      return stream;
    };

    const pool = new InProcessEnginePool({
      config,
      getExtraExtensions: () => [extPath],
      streamSimple: fakeStream,
      includeBuiltinExtensions: false,
    });

    try {
      const session = await pool.acquire({ chatId: 'chat-ext', cwd: workspaceDir });
      await session.syncModel(makeModel(), 'off');

      const promptsSeen: string[] = [];
      const notifications: Array<{ message: string; notifyType: string }> = [];

      session.setUiHandler({
        onStatus: () => {},
        onWidget: () => {},
        onNotify: (message, notifyType) => {
          notifications.push({ message, notifyType });
        },
        onUiPrompt: async (prompt) => {
          promptsSeen.push(`${prompt.method}:${prompt.title}`);
          return { promptId: prompt.id, confirmed: true };
        },
      });

      await session.runTurn({
        messageId: 'msg-ask',
        content: 'ask',
        contextWindow: 32_768,
        onEvent: () => {},
      });
      expect(promptsSeen).toEqual(['confirm:Apply change?']);
      expect(seenSystemPrompts[0]).toContain('CONFIRM=true');

      // Throwing extension emits error notification without crashing turn
      await session.runTurn({
        messageId: 'msg-boom',
        content: 'boom',
        contextWindow: 32_768,
        onEvent: () => {},
      });
      expect(
        notifications.some(
          (n) => n.notifyType === 'error' && n.message.includes('Simulated extension failure'),
        ),
      ).toBe(true);
      expect(seenSystemPrompts).toHaveLength(2);
    } finally {
      await pool.disposeAll();
    }
  });

  it('emits session_shutdown to extensions when releasing or disposing a session', async () => {
    const { config, rootDir, workspaceDir } = makeTempConfig();
    const extPath = path.join(rootDir, 'shutdown-ext.ts');
    const markerPath = path.join(rootDir, 'shutdown-reason.txt');

    fs.writeFileSync(
      extPath,
      [
        `import fs from "node:fs";`,
        `export default function (pi) {`,
        `  pi.on("session_shutdown", async (event) => {`,
        `    fs.writeFileSync(${JSON.stringify(markerPath)}, String(event.reason), "utf8");`,
        `  });`,
        `}`,
      ].join('\n'),
      'utf8',
    );

    const pool = new InProcessEnginePool({
      config,
      getExtraExtensions: () => [extPath],
      includeBuiltinExtensions: false,
    });

    try {
      await pool.acquire({ chatId: 'chat-shutdown', cwd: workspaceDir });
      expect(fs.existsSync(markerPath)).toBe(false);

      await pool.releaseChat('chat-shutdown');
      expect(fs.existsSync(markerPath)).toBe(true);
      expect(fs.readFileSync(markerPath, 'utf8')).toBe('quit');
    } finally {
      await pool.disposeAll();
    }
  });
});
