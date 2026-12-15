import { Menu, PanelLeft } from 'lucide-react';
import { Fragment } from 'react';
import { useFeatureRegistry } from '@/core/container/AppServicesContext';
import { IconButton } from '@/shared/ui/IconButton';

export interface TopStatusBarProps {
  title: string;
  activeRoute?: string;
  onNavigate?: (route: string) => void;
  onToggleMobileRail: () => void;
  onToggleDesktopRail: () => void;
}

export function TopStatusBar({
  title,
  activeRoute = '/chat',
  onNavigate = () => {},
  onToggleMobileRail,
  onToggleDesktopRail,
}: TopStatusBarProps) {
  const registry = useFeatureRegistry();
  const headerSlots = registry.getHeaderSlots();

  return (
    <header className="sticky top-0 z-20 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-header-glass backdrop-blur-md px-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <IconButton
          label="Open navigation"
          onClick={onToggleMobileRail}
          className="md:hidden"
        >
          <Menu className="h-4 w-4" />
        </IconButton>

        <IconButton
          label="Toggle sidebar"
          onClick={onToggleDesktopRail}
          className="hidden md:inline-flex"
        >
          <PanelLeft className="h-4 w-4" />
        </IconButton>

        <h1 className="truncate text-sm font-semibold tracking-tight text-ink-primary">
          {title}
        </h1>
      </div>

      <div className="flex items-center gap-2">
        {headerSlots.map((slot) => (
          <Fragment key={slot.id}>{slot.render({ activeRoute, navigate: onNavigate })}</Fragment>
        ))}
      </div>
    </header>
  );
}
