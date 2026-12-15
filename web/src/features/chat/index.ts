import { MessageSquare } from 'lucide-react';
import { createElement } from 'react';
import type { FeatureModule } from '@/core/extensions/contracts';
import { ChatSidebarList } from './components/ChatSidebarList';
import { ChatWorkspace } from './components/ChatWorkspace';

export const chatFeatureModule: FeatureModule = {
  id: 'chat',
  order: 10,
  nav: {
    id: 'nav-chat',
    label: 'Chat',
    route: '/chat',
    icon: MessageSquare,
  },
  railSlot: {
    id: 'rail-chat-history',
    order: 10,
    render: ({ activeRoute, navigate }) =>
      createElement(ChatSidebarList, { activeRoute, onNavigate: navigate }),
  },
  view: {
    route: '/chat',
    title: 'Chat Studio',
    render: ({ activeRoute, navigate }) =>
      createElement(ChatWorkspace, { activeRoute, onNavigate: navigate }),
  },
};
