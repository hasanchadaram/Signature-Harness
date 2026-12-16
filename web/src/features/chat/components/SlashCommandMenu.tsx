import type { PiSlashCommand } from '@/core/domain/pi';
import { Badge } from '@/shared/ui/Badge';

export interface SlashCommandMenuProps {
  query: string;
  commands: PiSlashCommand[];
  onSelect: (commandName: string) => void;
}

export function SlashCommandMenu({ query, commands, onSelect }: SlashCommandMenuProps) {
  const needle = query.replace(/^\//, '').trim().toLowerCase();
  const filtered = commands.filter(
    (cmd) =>
      cmd.name.toLowerCase().includes(needle) || cmd.description.toLowerCase().includes(needle),
  );

  if (filtered.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Pi slash commands"
      className="mx-auto mb-2 max-h-48 w-full max-w-3xl overflow-y-auto rounded-xl border border-border-default bg-surface p-1.5 shadow-lg"
    >
      {filtered.slice(0, 12).map((cmd) => (
        <button
          key={cmd.name}
          type="button"
          role="option"
          onClick={() => onSelect(cmd.name)}
          className="flex w-full items-start sm:items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-elevated transition-colors cursor-pointer"
        >
          <span className="min-w-0 flex-1 line-clamp-2 sm:line-clamp-none">
            <span className="font-mono font-semibold text-accent">/{cmd.name}</span>
            {cmd.description && (
              <span className="ml-2 text-ink-secondary">{cmd.description}</span>
            )}
          </span>
          <Badge tone="neutral">{cmd.source}</Badge>
        </button>
      ))}
    </div>
  );
}
