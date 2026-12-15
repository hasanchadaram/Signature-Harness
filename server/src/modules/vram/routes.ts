import { z } from 'zod';
import type { ServerExtensionContext } from '../../core/extensions/contracts.js';
import type {
  RouteRegistrar,
  WsCommandRegistrar,
} from '../../core/ports/transportPort.js';
import type { VramService } from './vramService.js';

const unloadSchema = z.object({
  modelId: z.string().trim().min(1),
});

export function registerVramRoutes(routes: RouteRegistrar, service: VramService): void {
  routes.get('/api/v1/vram', () => service.getSnapshot());

  routes.post('/api/v1/vram/unload', async (req) => {
    const body = unloadSchema.parse(req.body);
    return service.unloadModel(body.modelId);
  });

  routes.post('/api/v1/vram/unload-idle', () => service.unloadAllIdle());
}

export function registerVramWsHandlers(
  ws: WsCommandRegistrar,
  service: VramService,
  ctx: ServerExtensionContext,
): void {
  const pushSnapshot = async () => {
    const snapshot = await service.getSnapshot();
    ws.broadcast({ type: 'vram.snapshot', snapshot });
  };

  ctx.eventBus.on('model.state', () => {
    void pushSnapshot().catch(() => {});
  });

  ws.register('vram.subscribe', async (_cmd, conn) => {
    const snapshot = await service.getSnapshot();
    conn.send({ type: 'vram.snapshot', snapshot });
  });

  ws.register('vram.unload', async (cmd, conn) => {
    const snapshot = cmd.modelId
      ? await service.unloadModel(cmd.modelId)
      : await service.unloadAllIdle();
    conn.send({ type: 'vram.snapshot', snapshot });
  });
}
