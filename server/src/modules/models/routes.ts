import { z } from 'zod';
import type { ServerExtensionContext } from '../../core/extensions/contracts.js';
import type {
  RouteRegistrar,
  WsCommandRegistrar,
  WsConnection,
} from '../../core/ports/transportPort.js';
import type { ModelLifecycleService } from './modelLifecycleService.js';

const CACHE_TYPES = ['f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0'] as const;
const BASALT_KV_TYPES = ['fp16', 'int8', 'nvfp4', 'k8v4', 'k8v5', 'fp8', 'f32'] as const;
const BASALT_REASONING_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

const llamaLaunchConfigSchema = z.object({
  runtimeType: z.literal('llama-cpp').optional(),
  contextWindow: z.number().int().min(512).max(2_000_000),
  maxTokens: z.number().int().min(128).max(262_144),
  reasoning: z.boolean(),
  gpuLayers: z.number().int().min(-1).max(999),
  flashAttn: z.boolean(),
  cacheTypeK: z.enum(CACHE_TYPES),
  cacheTypeV: z.enum(CACHE_TYPES),
  parallelSlots: z.number().int().min(1).max(16),
  portMode: z.enum(['auto', 'fixed']),
  fixedPort: z.number().int().min(1024).max(65535).optional(),
  extraArgs: z.array(z.string()).default([]),
});

const basaltLaunchConfigSchema = z
  .object({
    runtimeType: z.literal('basalt'),
    launchMode: z.enum(['model', 'config']),
    modelPath: z.string().trim().max(512).optional(),
    configPath: z.string().trim().max(512).optional(),
    alias: z.string().trim().max(128).optional(),
    contextWindow: z.number().int().min(512).max(2_000_000),
    maxTokens: z.number().int().min(128).max(262_144),
    reasoning: z.boolean(),
    kv: z.enum(BASALT_KV_TYPES).optional(),
    gpu: z.string().trim().max(64).optional(),
    vision: z.string().trim().max(32).optional(),
    maxRunning: z.number().int().min(1).max(64).optional(),
    vramReserveMib: z.number().int().min(0).max(65_536).optional(),
    ramReserveMib: z.number().int().min(0).max(1_048_576).optional(),
    reasoningEffort: z.enum(BASALT_REASONING_EFFORTS).optional(),
    openBrowser: z.boolean().optional(),
    portMode: z.enum(['auto', 'fixed']),
    fixedPort: z.number().int().min(1024).max(65535).optional(),
    extraArgs: z.array(z.string()).default([]),
  })
  .superRefine((data, ctx) => {
    if (data.launchMode === 'model' && !data.modelPath?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['modelPath'],
        message: 'Basalt .basalt model path is required in model launch mode.',
      });
    }
    if (data.launchMode === 'config' && !data.configPath?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['configPath'],
        message: 'Basalt config file path is required in config launch mode.',
      });
    }
    if (data.portMode === 'fixed' && data.fixedPort === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fixedPort'],
        message: 'Fixed port is required when portMode is "fixed".',
      });
    }
  });

const launchConfigSchema = z.union([basaltLaunchConfigSchema, llamaLaunchConfigSchema]);

const buildCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  runtimeType: z.string().trim().min(1).max(40).optional(),
  executablePath: z.string().trim().min(1).max(512),
  notes: z.string().trim().max(500).optional(),
});

const buildUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  executablePath: z.string().trim().min(1).max(512).optional(),
  notes: z.string().trim().max(500).optional(),
});

const profileCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    buildId: z.string().trim().min(1).max(128),
    ggufPath: z.string().trim().max(512).optional(),
    mmprojPath: z.string().trim().max(512).optional(),
    config: launchConfigSchema,
  })
  .superRefine((data, ctx) => {
    if (data.config.runtimeType !== 'basalt' && !data.ggufPath?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ggufPath'],
        message: 'GGUF model path is required.',
      });
    }
  });

const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  buildId: z.string().trim().min(1).max(128).optional(),
  ggufPath: z.string().trim().max(512).optional(),
  mmprojPath: z.string().trim().max(512).nullable().optional(),
  config: launchConfigSchema.optional(),
});

const inspectBasaltConfigSchema = z.object({
  configPath: z.string().trim().min(1).max(512),
});

const duplicateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
  })
  .optional();

const scanSchema = z.object({
  directory: z.string().trim().min(1).max(512),
});

const loadSchema = z.object({
  profileId: z.string().trim().min(1).max(128),
});

export function registerModelRoutes(
  routes: RouteRegistrar,
  service: ModelLifecycleService,
  ctx: ServerExtensionContext,
): void {
  routes.get('/api/v1/builds', () => service.listBuilds());

  routes.post('/api/v1/builds', async (req, reply) => {
    const body = buildCreateSchema.parse(req.body);
    const created = await service.createBuild(body);
    return reply.code(201).send(created);
  });

  routes.patch('/api/v1/builds/:id', async (req) => {
    const body = buildUpdateSchema.parse(req.body);
    return service.updateBuild(req.params.id, body);
  });

  routes.delete('/api/v1/builds/:id', (_req, reply) => {
    service.deleteBuild(_req.params.id);
    return reply.code(204).send();
  });

  routes.get('/api/v1/models/profiles', () => service.listProfiles());

  routes.post('/api/v1/models/profiles', (req, reply) => {
    const body = profileCreateSchema.parse(req.body);
    const created = service.createProfile(body);
    return reply.code(201).send(created);
  });

  routes.patch('/api/v1/models/profiles/:id', (req) => {
    const body = profileUpdateSchema.parse(req.body);
    return service.updateProfile(req.params.id, body);
  });

  routes.post('/api/v1/models/profiles/:id/duplicate', (req, reply) => {
    const body = duplicateSchema.parse(req.body ?? undefined);
    const copy = service.duplicateProfile(req.params.id, body?.name);
    return reply.code(201).send(copy);
  });

  routes.delete('/api/v1/models/profiles/:id', (req, reply) => {
    service.deleteProfile(req.params.id);
    return reply.code(204).send();
  });

  routes.post('/api/v1/models/scan', async (req) => {
    const body = scanSchema.parse(req.body);
    return service.scanDirectory(body.directory);
  });

  routes.post('/api/v1/models/basalt/inspect-config', async (req) => {
    const body = inspectBasaltConfigSchema.parse(req.body);
    return service.inspectBasaltConfig(body.configPath);
  });

  routes.get('/api/v1/models/hints', () => ({
    defaultSearchDirs: ctx.config.defaultSearchDirs,
    runtimeTypes: ctx.runtimeRegistry.listTypes(),
  }));

  routes.get('/api/v1/models/status', () => ({
    status: service.getActiveStatus(),
    logs: service.getLogs(),
  }));

  routes.post('/api/v1/models/load', async (req) => {
    const body = loadSchema.parse(req.body);
    return service.loadProfile(body.profileId);
  });

  routes.post('/api/v1/models/unload', async () => {
    return service.unloadActive();
  });
}

export function registerModelWsHandlers(
  ws: WsCommandRegistrar,
  service: ModelLifecycleService,
  ctx: ServerExtensionContext,
): void {
  const logSubscribers = new Set<WsConnection>();

  ctx.eventBus.on('model.state', ({ status }) => {
    ws.broadcast({ type: 'models.state', status });
  });
  ctx.eventBus.on('model.log', ({ entry }) => {
    if (logSubscribers.size === 0) return;
    for (const conn of logSubscribers) {
      conn.send({ type: 'models.log', entry });
    }
  });

  ws.register('models.subscribe', (_cmd, conn) => {
    conn.send({ type: 'models.state', status: service.getActiveStatus() });
  });

  ws.register('models.subscribe_logs', (_cmd, conn) => {
    logSubscribers.add(conn);
    conn.onClose(() => {
      logSubscribers.delete(conn);
    });
    for (const entry of service.getLogs()) {
      conn.send({ type: 'models.log', entry });
    }
  });

  ws.register('models.unsubscribe_logs', (_cmd, conn) => {
    logSubscribers.delete(conn);
  });
}
