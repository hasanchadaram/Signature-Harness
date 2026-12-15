import { useState } from 'react';
import { useFeatureRegistry } from '@/core/container/AppServicesContext';
import { NavigationRail } from './NavigationRail';
import { TopStatusBar } from './TopStatusBar';
import { useRouter } from './useRouter';

export interface WorkbenchShellProps {
  initialRoute?: string;
}

export function WorkbenchShell({ initialRoute }: WorkbenchShellProps) {
  const registry = useFeatureRegistry();
  const { route, navigate } = useRouter(initialRoute);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(true);

  const activeView = registry.getView(route) ?? registry.getView('/chat');

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-canvas text-ink-primary">
      <NavigationRail
        activeRoute={route}
        mobileOpen={mobileOpen}
        desktopOpen={desktopOpen}
        onNavigate={navigate}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopStatusBar
          title={activeView?.title ?? 'Signature Harness'}
          activeRoute={route}
          onNavigate={navigate}
          onToggleMobileRail={() => setMobileOpen((prev) => !prev)}
          onToggleDesktopRail={() => setDesktopOpen((prev) => !prev)}
        />

        <main className="min-h-0 flex-1 overflow-hidden">
          {activeView ? activeView.render({ activeRoute: route, navigate }) : null}
        </main>
      </div>
    </div>
  );
}
