import { createElement } from 'react';
import type { FeatureModule } from '@/core/extensions/contracts';
import { VramStatusPill } from './components/VramStatusPill';

export const vramFeatureModule: FeatureModule = {
  id: 'vram',
  order: 30,
  headerSlot: {
    id: 'header-vram-telemetry',
    order: 10,
    render: () => createElement(VramStatusPill),
  },
};
