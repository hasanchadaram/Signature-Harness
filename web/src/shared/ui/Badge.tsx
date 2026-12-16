import type { ReactNode } from 'react';
import { cn } from '@/shared/utils/cn';

export type BadgeTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'stream' | 'accent';

export interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  pulse?: boolean;
  children: ReactNode;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-well text-ink-secondary border-border-default',
  ok: 'bg-ok-tint text-ok border-ok/30',
  warn: 'bg-warn-tint text-warn border-warn/30',
  danger: 'bg-danger-tint text-danger border-danger/30',
  stream: 'bg-stream-tint text-stream border-stream/30',
  accent: 'bg-accent-tint text-accent border-accent-border',
};

const dotClasses: Record<BadgeTone, string> = {
  neutral: 'bg-ink-muted',
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  stream: 'bg-stream',
  accent: 'bg-accent',
};

export function Badge({ tone = 'neutral', dot = false, pulse = false, children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium leading-4 tabular-nums',
        toneClasses[tone],
        className,
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn('h-1.5 w-1.5 rounded-full', dotClasses[tone], pulse && 'animate-pulse')}
        />
      )}
      {children}
    </span>
  );
}
