import crypto from 'node:crypto';
import type {
  ContextUsage,
  PiSlashCommand,
  PiThinkingLevel,
  PiUiPrompt,
  PiUiPromptResponse,
} from '@signature-harness/contracts';
import type {
  Api,
  AssistantMessageEventStream,
  Model,
  SimpleStreamOptions,
  TranscriptContext,
} from '@signature-harness/ai';
import type {
  AgentSession,
  ExtensionUIDialogOptions,
  ExtensionUIContext,
  ModelRuntime,
} from '@signature-harness/engine';
import type {
  EngineSessionPort,
  EngineTurnRequest,
  EngineTurnResult,
  EngineUiHandler,
} from '../../core/ports/engineSessionPort.js';
import type { EngineModelDescriptor } from '../../core/ports/inferenceSchedulerPort.js';
import { LOCAL_PROVIDER_ID } from '../../core/runtime/inferenceScheduler.js';
import { EngineTurnEventMapper } from './eventMapper.js';

export type EngineStreamSimpleFn = (
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
) => AssistantMessageEventStream;

function toAiModel(model: EngineModelDescriptor, providerId: string): Model<Api> {
  return {
    id: model.id,
    name: model.name,
    api: model.api as Api,
    provider: providerId,
    baseUrl: model.baseUrl,
    reasoning: model.reasoning,
    input: model.input,
    cost: model.cost,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
  };
}

export class InProcessEngineSession implements EngineSessionPort {
  readonly chatId: string;
  readonly cwd: string;

  private readonly session: AgentSession;
  private readonly modelRuntime: ModelRuntime;
  private readonly streamSimpleOverride?: EngineStreamSimpleFn;
  private activeTurnUnsub: (() => void) | null = null;
  private uiHandler: EngineUiHandler | null = null;
  private lastModelSignature: string | null = null;
  private alive = true;
  private disposed = false;

  private constructor(
    chatId: string,
    cwd: string,
    session: AgentSession,
    modelRuntime: ModelRuntime,
    streamSimpleOverride?: EngineStreamSimpleFn,
  ) {
    this.chatId = chatId;
    this.cwd = cwd;
    this.session = session;
    this.modelRuntime = modelRuntime;
    this.streamSimpleOverride = streamSimpleOverride;
  }

  static async create(options: {
    chatId: string;
    cwd: string;
    session: AgentSession;
    modelRuntime: ModelRuntime;
    streamSimple?: EngineStreamSimpleFn;
  }): Promise<InProcessEngineSession> {
    const wrapper = new InProcessEngineSession(
      options.chatId,
      options.cwd,
      options.session,
      options.modelRuntime,
      options.streamSimple,
    );

    await options.session.bindExtensions({
      mode: 'rpc',
      uiContext: wrapper.buildExtensionUiContext(),
      onError: (err) => {
        wrapper.uiHandler?.onNotify(
          `Extension error (${err.event}): ${err.error}`,
          'error',
        );
      },
    });

    return wrapper;
  }

  get sessionFile(): string | undefined {
    return this.session.sessionFile;
  }

  get isAlive(): boolean {
    return this.alive && !this.disposed;
  }

  setUiHandler(handler: EngineUiHandler | null): void {
    this.uiHandler = handler;
  }

  async syncModel(model: EngineModelDescriptor, thinkingLevel: PiThinkingLevel): Promise<void> {
    const providerId = model.provider || LOCAL_PROVIDER_ID;
    const api = model.api as Api;
    const signature = JSON.stringify({
      id: model.id,
      provider: providerId,
      api: model.api,
      baseUrl: model.baseUrl,
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
      reasoning: model.reasoning,
      input: model.input,
    });

    if (signature !== this.lastModelSignature) {
      this.modelRuntime.registerProvider(providerId, {
        name: 'Signature Local',
        baseUrl: model.baseUrl,
        apiKey: 'local',
        api,
        models: [
          {
            id: model.id,
            name: model.name,
            api,
            baseUrl: model.baseUrl,
            reasoning: model.reasoning,
            input: model.input,
            cost: model.cost,
            contextWindow: model.contextWindow,
            maxTokens: model.maxTokens,
          },
        ],
        ...(this.streamSimpleOverride ? { streamSimple: this.streamSimpleOverride } : {}),
      });

      const resolved = this.modelRuntime.getModel(providerId, model.id) ?? toAiModel(model, providerId);
      await this.session.setModel(resolved);
      this.lastModelSignature = signature;
    }

    this.session.setThinkingLevel(thinkingLevel);
  }

  async runTurn(request: EngineTurnRequest): Promise<EngineTurnResult> {
    const mapper = new EngineTurnEventMapper(this.chatId, request.messageId, {
      contextWindow: request.contextWindow,
    });
    const unsub = this.session.subscribe((rawEvent) => {
      const mapped = mapper.mapEvent(rawEvent);
      for (const ev of mapped) {
        try {
          request.onEvent(ev);
        } catch {
          // Listener failure must not break event mapping or the session turn.
        }
      }
    });
    this.activeTurnUnsub = unsub;

    let thrownError: string | null = null;
    try {
      await this.session.prompt(request.content);
    } catch (err) {
      thrownError = err instanceof Error ? err.message : 'Engine turn execution failed.';
    } finally {
      unsub();
      if (this.activeTurnUnsub === unsub) {
        this.activeTurnUnsub = null;
      }
    }

    return {
      text: mapper.text,
      steps: mapper.steps,
      blocks: mapper.blocks,
      error: mapper.error ?? thrownError,
      aborted: mapper.wasAborted,
      ...(thrownError ? { failedWithException: true } : {}),
    };
  }

  async steer(content: string): Promise<void> {
    await this.session.steer(content);
  }

  async followUp(content: string): Promise<void> {
    await this.session.followUp(content);
  }

  clearQueue(): { steering: string[]; followUp: string[] } {
    return this.session.clearQueue();
  }

  async abort(): Promise<void> {
    await this.session.abort();
  }

  listCommands(): PiSlashCommand[] {
    const extensionCommands: PiSlashCommand[] = this.session.extensionRunner
      .getRegisteredCommands()
      .map((cmd) => ({
        name: cmd.invocationName,
        description: cmd.description ?? '',
        source: 'extension',
      }));

    const templates: PiSlashCommand[] = this.session.promptTemplates.map((tpl) => ({
      name: tpl.name,
      description: tpl.description ?? '',
      source: 'prompt',
    }));

    const skills: PiSlashCommand[] = this.session.resourceLoader.getSkills().skills.map((skill) => ({
      name: `skill:${skill.name}`,
      description: skill.description ?? '',
      source: 'skill',
    }));

    return [...extensionCommands, ...templates, ...skills];
  }

  getContextUsage(): ContextUsage | null {
    const usage = this.session.getContextUsage();
    if (!usage) return null;
    return {
      tokens: usage.tokens,
      contextWindow: usage.contextWindow,
      percent: usage.percent,
    };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.alive = false;
    this.uiHandler = null;
    this.activeTurnUnsub?.();
    this.activeTurnUnsub = null;

    if (this.session.extensionRunner.hasHandlers('session_shutdown')) {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          this.session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' }),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 3_000);
            timer.unref();
          }),
        ]);
      } catch {
        // Ignore shutdown handler errors so synchronous session disposal always proceeds.
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    try {
      this.session.dispose();
    } catch {
      // Ignore disposal errors so shutdown always proceeds cleanly.
    }
  }

  private async requestUiPrompt(
    prompt: PiUiPrompt,
    opts?: ExtensionUIDialogOptions,
  ): Promise<PiUiPromptResponse> {
    const handler = this.uiHandler;
    if (!handler || opts?.signal?.aborted) {
      return { promptId: prompt.id, cancelled: true };
    }

    return new Promise<PiUiPromptResponse>((resolve) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;

      const finish = (response: PiUiPromptResponse) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        opts?.signal?.removeEventListener('abort', onAbort);
        resolve(response);
      };

      const onAbort = () => finish({ promptId: prompt.id, cancelled: true });
      opts?.signal?.addEventListener('abort', onAbort, { once: true });

      if (typeof opts?.timeout === 'number' && opts.timeout > 0) {
        timer = setTimeout(() => {
          finish({ promptId: prompt.id, cancelled: true });
        }, opts.timeout);
      }

      void handler
        .onUiPrompt(prompt)
        .then(finish)
        .catch(() => finish({ promptId: prompt.id, cancelled: true }));
    });
  }

  private buildExtensionUiContext(): ExtensionUIContext {
    return {
      select: async (title, options, opts) => {
        const res = await this.requestUiPrompt(
          {
            id: crypto.randomUUID(),
            chatId: this.chatId,
            method: 'select',
            title,
            options,
            ...(typeof opts?.timeout === 'number' ? { timeout: opts.timeout } : {}),
          },
          opts,
        );
        return 'value' in res ? res.value : undefined;
      },
      confirm: async (title, message, opts) => {
        const res = await this.requestUiPrompt(
          {
            id: crypto.randomUUID(),
            chatId: this.chatId,
            method: 'confirm',
            title,
            message,
            ...(typeof opts?.timeout === 'number' ? { timeout: opts.timeout } : {}),
          },
          opts,
        );
        return 'confirmed' in res ? res.confirmed : false;
      },
      input: async (title, placeholder, opts) => {
        const res = await this.requestUiPrompt(
          {
            id: crypto.randomUUID(),
            chatId: this.chatId,
            method: 'input',
            title,
            ...(placeholder !== undefined ? { placeholder } : {}),
            ...(typeof opts?.timeout === 'number' ? { timeout: opts.timeout } : {}),
          },
          opts,
        );
        return 'value' in res ? res.value : undefined;
      },
      editor: async (title, prefill) => {
        const res = await this.requestUiPrompt({
          id: crypto.randomUUID(),
          chatId: this.chatId,
          method: 'editor',
          title,
          ...(prefill !== undefined ? { prefill } : {}),
        });
        return 'value' in res ? res.value : undefined;
      },
      notify: (message, type) => {
        this.uiHandler?.onNotify(message, type ?? 'info');
      },
      onTerminalInput: () => () => {},
      setStatus: (key, text) => {
        this.uiHandler?.onStatus(key, text);
      },
      setWorkingMessage: () => {},
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setWidget: (key, content, options) => {
        if (content === undefined || Array.isArray(content)) {
          this.uiHandler?.onWidget(key, content, options?.placement);
        }
      },
      setFooter: () => {},
      setHeader: () => {},
      setTitle: () => {},
      custom: async () => undefined as never,
      pasteToEditor: () => {},
      setEditorText: () => {},
      getEditorText: () => '',
      addAutocompleteProvider: () => {},
      setEditorComponent: () => {},
      getEditorComponent: () => undefined,
      get theme(): ExtensionUIContext['theme'] {
        return undefined;
      },
      getAllThemes: () => [],
      getTheme: () => undefined,
      setTheme: () => ({ success: false, error: 'TUI themes are not used in web UI mode.' }),
      getToolsExpanded: () => false,
      setToolsExpanded: () => {},
    };
  }
}
