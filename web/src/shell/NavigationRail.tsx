import { X } from 'lucide-react';
import { useFeatureRegistry } from '@/core/container/AppServicesContext';
import { IconButton } from '@/shared/ui/IconButton';
import { cn } from '@/shared/utils/cn';

export interface NavigationRailProps {
  activeRoute: string;
  mobileOpen: boolean;
  desktopOpen: boolean;
  onNavigate: (route: string) => void;
  onCloseMobile: () => void;
}

export function NavigationRail({
  activeRoute,
  mobileOpen,
  desktopOpen,
  onNavigate,
  onCloseMobile,
}: NavigationRailProps) {
  const registry = useFeatureRegistry();
  const navItems = registry.getNavItems();
  const railSlots = registry.getRailSlots();

  function handleNavigate(route: string) {
    onNavigate(route);
    onCloseMobile();
  }

  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
        />
      )}

      <aside
        aria-label="Workbench navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[272px] shrink-0 flex-col border-r border-border-default bg-rail transition-transform duration-200 ease-out md:static md:z-auto',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          desktopOpen ? 'md:translate-x-0' : 'md:hidden',
        )}
      >
        <div className="flex h-[52px] items-center justify-between border-b border-border-subtle px-4">
          <button
            type="button"
            onClick={() => handleNavigate('/chat')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent-border bg-accent-tint font-mono text-xs font-bold text-accent">
              S
            </span>
            <span className="flex flex-col">
              <span className="text-xs font-semibold tracking-tight text-ink-primary">
                Signature Harness
              </span>
              <span className="font-mono text-[10px] text-ink-muted">v0.1.0</span>
            </span>
          </button>

          <IconButton label="Close navigation" onClick={onCloseMobile} className="md:hidden -mr-1.5">
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        <nav className="border-b border-border-subtle p-3 space-y-1" aria-label="Workspaces">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              activeRoute === item.route || activeRoute.startsWith(`${item.route}/`);
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavigate(item.route)}
                className={cn(
                  'flex min-h-10 w-full items-center gap-2.5 rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer',
                  active
                    ? 'border-accent-border bg-accent-tint text-ink-primary'
                    : 'border-transparent text-ink-secondary hover:bg-elevated/70 hover:text-ink-primary',
                )}
              >
                <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-ink-muted')} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {railSlots.map((slot) => (
            <div key={slot.id}>
              {slot.render({ activeRoute, navigate: handleNavigate })}
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}
