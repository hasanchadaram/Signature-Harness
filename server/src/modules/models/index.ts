import type { ServerExtensionModule } from '../../core/extensions/contracts.js';
import type { ModelLifecycleService } from './modelLifecycleService.js';
import { registerModelRoutes, registerModelWsHandlers } from './routes.js';

export function createModelsExtensionModule(service: ModelLifecycleService): ServerExtensionModule {
  return {
    id: 'models',
    order: 20,
    registerRoutes(routes, ctx) {
      ctx.registerResidencyProvider(service);
      registerModelRoutes(routes, service, ctx);
    },
    registerWsHandlers(ws, ctx) {
      registerModelWsHandlers(ws, service, ctx);
    },
    async onStart() {
      await service.recoverOrphanProcesses();
    },
    async onStop() {
      await service.shutdown();
    },
  };
}
