import type { ServerExtensionModule } from '../../core/extensions/contracts.js';
import type { VramService } from './vramService.js';
import { registerVramRoutes, registerVramWsHandlers } from './routes.js';

export function createVramExtensionModule(service: VramService): ServerExtensionModule {
  let pollTimer: NodeJS.Timeout | null = null;

  return {
    id: 'vram',
    order: 30,
    registerRoutes(routes) {
      registerVramRoutes(routes, service);
    },
    registerWsHandlers(ws, ctx) {
      registerVramWsHandlers(ws, service, ctx);
      pollTimer = setInterval(() => {
        if (!ws.hasClients()) return;
        void service
          .getSnapshot()
          .then((snapshot) => ws.broadcast({ type: 'vram.snapshot', snapshot }))
          .catch(() => {});
      }, 2_500);
      pollTimer.unref();
    },
    onStop() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    },
  };
}
