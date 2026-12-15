import type { FastifyInstance } from 'fastify';
import {
  InProcessEnginePool,
} from './adapters/engine/inProcessEnginePool.js';
import type { EngineStreamSimpleFn } from './adapters/engine/inProcessEngineSession.js';
import { BasaltRuntimeAdapter } from './adapters/runtimes/basaltAdapter.js';
import { FilesystemModelScanner } from './adapters/runtimes/ggufScanner.js';
import { LlamaCppRuntimeAdapter } from './adapters/runtimes/llamaCppAdapter.js';
import { WindowsProcessTreeController } from './adapters/runtimes/processTree.js';
import { SqliteChatStore } from './adapters/storage/sqliteChatStore.js';
import { openDatabase } from './adapters/storage/sqliteDb.js';
import { SqliteModelStore } from './adapters/storage/sqliteModelStore.js';
import { NvidiaSmiProvider } from './adapters/telemetry/nvidiaSmiProvider.js';
import { createHttpServer } from './adapters/transport/httpServer.js';
import { WsHub } from './adapters/transport/wsHub.js';
import { loadServerConfig } from './config.js';
import { RuntimeEventBus } from './core/events/eventBus.js';
import type {
  ServerConfig,
  ServerExtensionContext,
  ServerExtensionModule,
} from './core/extensions/contracts.js';
import {
  ExtensionCoordinationState,
  ModelRuntimeRegistry,
  ServerExtensionRegistry,
} from './core/extensions/registry.js';
import type { EngineSessionPoolPort } from './core/ports/engineSessionPort.js';
import type { InferenceSchedulerPort } from './core/ports/inferenceSchedulerPort.js';
import type { RunManagerPort } from './core/ports/runManagerPort.js';
import type {
  ModelDirectoryScannerPort,
  ModelRuntimeAdapter,
  ProcessTreeController,
} from './core/ports/runtimePort.js';
import type { GpuTelemetryPort } from './core/ports/vramPort.js';
import { RunManager } from './core/runs/runManager.js';
import { LocalInferenceScheduler } from './core/runtime/inferenceScheduler.js';
import { ChatService } from './modules/chat/chatService.js';
import { createChatExtensionModule } from './modules/chat/index.js';
import { createModelsExtensionModule } from './modules/models/index.js';
import { ModelLifecycleService } from './modules/models/modelLifecycleService.js';
import { createVramExtensionModule } from './modules/vram/index.js';
import { VramService } from './modules/vram/vramService.js';

export interface ServerDependencies {
  config?: Partial<ServerConfig>;
  runtimeAdapters?: ModelRuntimeAdapter[];
  scanner?: ModelDirectoryScannerPort;
  processTree?: ProcessTreeController;
  gpuTelemetry?: GpuTelemetryPort;
  enginePool?: EngineSessionPoolPort;
  inferenceScheduler?: InferenceSchedulerPort;
  runManager?: RunManagerPort;
  streamSimple?: EngineStreamSimpleFn;
  extraModules?: ServerExtensionModule[];
}

export interface HarnessServerInstance {
  app: FastifyInstance;
  config: ServerConfig;
  eventBus: RuntimeEventBus;
  wsHub: WsHub;
  modelLifecycle: ModelLifecycleService;
  vramService: VramService;
  chatService: ChatService;
  enginePool: EngineSessionPoolPort;
  inferenceScheduler: InferenceSchedulerPort;
  runManager: RunManagerPort;
  start(): Promise<string>;
  stop(): Promise<void>;
}

export async function createHarnessServer(
  deps: ServerDependencies = {},
): Promise<HarnessServerInstance> {
  const config = loadServerConfig(deps.config);
  const db = openDatabase(config.dbPath);
  const modelStore = new SqliteModelStore(db);
  const chatStore = new SqliteChatStore(db);

  const eventBus = new RuntimeEventBus();
  const wsHub = new WsHub();
  const coordination = new ExtensionCoordinationState();
  const processTree = deps.processTree ?? new WindowsProcessTreeController();
  const scanner = deps.scanner ?? new FilesystemModelScanner();
  const gpuTelemetry = deps.gpuTelemetry ?? new NvidiaSmiProvider();

  const runtimeRegistry = new ModelRuntimeRegistry();
  const adapters = deps.runtimeAdapters ?? [
    new LlamaCppRuntimeAdapter(processTree),
    new BasaltRuntimeAdapter(processTree),
  ];
  for (const adapter of adapters) {
    runtimeRegistry.register(adapter);
  }

  const extContext: ServerExtensionContext = {
    config,
    eventBus,
    runtimeRegistry,
    registerResidencyProvider: (provider) => coordination.registerResidencyProvider(provider),
    getResidencyProviders: () => coordination.getResidencyProviders(),
    registerBusyGuard: (guard) => coordination.registerBusyGuard(guard),
    getBusyReason: () => coordination.getBusyReason(),
  };

  const modelLifecycle = new ModelLifecycleService({
    store: modelStore,
    runtimeRegistry,
    scanner,
    processTree,
    gpuTelemetry,
    eventBus,
    getBusyReason: () => coordination.getBusyReason(),
  });

  const vramService = new VramService(gpuTelemetry, () => coordination.getResidencyProviders());
  const inferenceScheduler = deps.inferenceScheduler ?? new LocalInferenceScheduler(modelLifecycle);
  const runManager = deps.runManager ?? new RunManager();

  const extensionRegistry = new ServerExtensionRegistry();

  const enginePool =
    deps.enginePool ??
    new InProcessEnginePool({
      config,
      getExtraExtensions: () => extensionRegistry.collectEngineExtensions(),
      isChatBusy: (chatId) => runManager.isChatBusy(chatId),
      streamSimple: deps.streamSimple,
    });

  const chatService = new ChatService({
    config,
    store: chatStore,
    enginePool,
    inferenceScheduler,
    runManager,
  });

  extensionRegistry
    .register(createChatExtensionModule(chatService, runManager))
    .register(createModelsExtensionModule(modelLifecycle))
    .register(createVramExtensionModule(vramService));

  for (const mod of deps.extraModules ?? []) {
    extensionRegistry.register(mod);
  }

  const app = await createHttpServer({
    config,
    registry: extensionRegistry,
    extContext,
    wsHub,
  });

  return {
    app,
    config,
    eventBus,
    wsHub,
    modelLifecycle,
    vramService,
    chatService,
    enginePool,
    inferenceScheduler,
    runManager,
    async start(): Promise<string> {
      await extensionRegistry.startAll(extContext);
      return app.listen({ port: config.port, host: config.host });
    },
    async stop(): Promise<void> {
      await runManager.cancelAll();
      await enginePool.disposeAll();
      await app.close();
      await extensionRegistry.stopAll();
      db.close();
    },
  };
}
