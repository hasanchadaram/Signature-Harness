import { X } from 'lucide-react';
import { memo } from 'react';
import type { PiStatusEntry, PiWidgetEntry } from '@/core/domain/pi';
import { Badge } from '@/shared/ui/Badge';
import { cn } from '@/shared/utils/cn';

export interface PiNotificationItem {
  id: string;
  message: string;
  notifyType: 'info' | 'warning' | 'error';
}

export interface PiStatusStripProps {
  statuses: PiStatusEntry[];
  widgets: PiWidgetEntry[];
  notifications: PiNotificationItem[];
  onDismissNotification: (id: string) => void;
}

export const PiStatusStrip = memo(function PiStatusStrip({
  statuses,
  widgets,
  notifications,
  onDismissNotification,
}: PiStatusStripProps) {
  const visibleStatuses = statuses.filter((s) => Boolean(s.text));
  const visibleWidgets = widgets.filter((w) => w.lines && w.lines.length > 0);

  if (visibleStatuses.length === 0 && visibleWidgets.length === 0 && notifications.length === 0) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-2 pb-2">
      {notifications.map((item) => (
        <div
          key={item.id}
          role="status"
          className={cn(
            'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
            item.notifyType === 'error'
              ? 'border-danger/30 bg-danger-tint text-danger'
              : item.notifyType === 'warning'
                ? 'border-warn/30 bg-warn-tint text-warn'
                : 'border-border-default bg-surface text-ink-secondary',
          )}
        >
          <span>{item.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => onDismissNotification(item.id)}
            className="p-0.5 rounded hover:bg-elevated cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}

      {visibleStatuses.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Pi extension status">
          {visibleStatuses.map((entry) => (
            <Badge key={entry.key} tone="neutral">
              <span className="text-ink-muted">{entry.key}:</span>
              <span className="text-ink-primary">{entry.text}</span>
            </Badge>
          ))}
        </div>
      )}

      {visibleWidgets.map((widget) => (
        <div
          key={widget.key}
          className="rounded-xl border border-border-subtle bg-well px-3 py-2 font-mono text-[11px] text-ink-secondary"
        >
          {widget.lines!.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      ))}
    </div>
  );
});
