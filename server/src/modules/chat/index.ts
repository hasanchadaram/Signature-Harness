import type { ServerExtensionModule } from '../../core/extensions/contracts.js';
import type { RunManagerPort } from '../../core/ports/runManagerPort.js';
import type { ChatService } from './chatService.js';
import { registerChatRoutes, registerChatWsHandlers } from './routes.js';

export function createChatExtensionModule(
  service: ChatService,
  runManager: RunManagerPort,
): ServerExtensionModule {
  return {
    id: 'chat',
    order: 10,
    onStart(ctx) {
      ctx.registerBusyGuard(runManager);
      service.reconcileInterruptedRuns();
    },
    registerRoutes(routes) {
      registerChatRoutes(routes, service);
    },
    registerWsHandlers(ws) {
      registerChatWsHandlers(ws, service);
    },
  };
}
