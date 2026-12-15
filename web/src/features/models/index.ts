import { Cpu } from 'lucide-react';
import { createElement } from 'react';
import type { FeatureModule } from '@/core/extensions/contracts';
import { ActiveModelPill } from './components/ActiveModelPill';
import { ModelsWorkspace } from './components/ModelsWorkspace';

export const modelsFeatureModule: FeatureModule = {
  id: 'models',
  order: 20,
  nav: {
    id: 'nav-models',
    label: 'Models',
    route: '/models',
    icon: Cpu,
  },
  headerSlot: {
    id: 'header-active-model',
    order: 5,
    render: (ctx) =>
      createElement(ActiveModelPill, {
        onOpenModels: () => {
          if (ctx?.navigate) {
            ctx.navigate('/models');
          } else {
            window.location.hash = '#/models';
          }
        },
      }),
  },
  view: {
    route: '/models',
    title: 'Local Models',
    render: () => createElement(ModelsWorkspace),
  },
};
