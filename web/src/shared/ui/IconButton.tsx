import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/shared/utils/cn';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
}

const DISPLAY_TOKENS = new Set(['hidden', 'block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid']);

export function IconButton({ label, type = 'button', className, children, ...rest }: IconButtonProps) {
  const hasBaseDisplay = className
    ? className.split(/\s+/).some((token) => DISPLAY_TOKENS.has(token))
    : false;

  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        !hasBaseDisplay && 'inline-flex',
        'items-center justify-center min-h-10 min-w-10 rounded-xl border border-transparent text-ink-secondary hover:text-ink-primary hover:bg-elevated transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
