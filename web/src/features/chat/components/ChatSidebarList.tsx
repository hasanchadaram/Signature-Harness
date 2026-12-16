import { Check, MessageSquare, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { ChatSummary } from '@/core/domain/chat';
import { useChatList } from '@/features/chat/hooks/useChatList';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { cn } from '@/shared/utils/cn';
import { formatRelativeTime } from '@/shared/utils/format';

export interface ChatSidebarListProps {
  activeRoute: string;
  onNavigate: (route: string) => void;
}

export function extractChatIdFromRoute(route: string): string | null {
  if (!route.startsWith('/chat/')) return null;
  const rest = route.slice('/chat/'.length).trim();
  return rest || null;
}

export function ChatSidebarList({ activeRoute, onNavigate }: ChatSidebarListProps) {
  const { chats, loading, createChat, renameChat, deleteChat } = useChatList();
  const activeChatId = extractChatIdFromRoute(activeRoute);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ChatSummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleNewChat() {
    const created = await createChat();
    onNavigate(`/chat/${created.id}`);
  }

  function startRename(chat: ChatSummary) {
    setEditingId(chat.id);
    setTitleDraft(chat.title);
  }

  async function commitRename(id: string) {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setBusyId(id);
    try {
      await renameChat(id, trimmed);
      setEditingId(null);
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setBusyId(targetId);
    try {
      await deleteChat(targetId);
      setDeleteTarget(null);
      if (activeChatId === targetId) {
        const remaining = chats.filter((c) => c.id !== targetId);
        onNavigate(remaining.length > 0 ? `/chat/${remaining[0].id}` : '/chat');
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="primary"
        className="w-full justify-center"
        onClick={() => void handleNewChat()}
      >
        <Plus className="h-4 w-4" />
        New Chat
      </Button>

      <div className="flex items-center justify-between px-1">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
          Chats
        </span>
        <span className="font-mono text-[11px] tabular-nums text-ink-muted">
          {chats.length}
        </span>
      </div>

      {loading && chats.length === 0 ? (
        <p className="px-2 py-3 text-xs text-ink-muted">Loading threads...</p>
      ) : chats.length === 0 ? (
        <p className="px-2 py-3 text-xs text-ink-muted">No conversations yet.</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="Chat history">
          {chats.map((chat) => {
            const isActive = activeChatId === chat.id;
            const isEditing = editingId === chat.id;

            return (
              <li key={chat.id}>
                {isEditing ? (
                  <div className="flex items-center gap-1 rounded-xl border border-accent-border bg-surface px-2 py-1.5">
                    <input
                      type="text"
                      value={titleDraft}
                      aria-label="Rename chat title"
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename(chat.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="min-w-0 flex-1 bg-transparent text-xs text-ink-primary outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Save chat title"
                      disabled={busyId === chat.id}
                      onClick={() => void commitRename(chat.id)}
                      className="p-1 text-ok hover:bg-elevated rounded-md cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel rename"
                      onClick={() => setEditingId(null)}
                      className="p-1 text-ink-muted hover:bg-elevated rounded-md cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div
                    className={cn(
                      'group flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors',
                      isActive
                        ? 'border-accent-border bg-accent-tint text-ink-primary'
                        : 'border-transparent text-ink-secondary hover:bg-elevated/70 hover:text-ink-primary',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate(`/chat/${chat.id}`)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left cursor-pointer"
                    >
                      <MessageSquare
                        className={cn(
                          'mt-0.5 h-3.5 w-3.5 shrink-0',
                          isActive ? 'text-accent' : 'text-ink-muted',
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{chat.title}</span>
                        <span className="mt-0.5 block font-mono text-[10px] tabular-nums text-ink-muted">
                          {formatRelativeTime(chat.updatedAt)} · {chat.messageCount} msgs
                        </span>
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        aria-label={`Rename ${chat.title}`}
                        onClick={() => startRename(chat)}
                        className="inline-flex min-h-9 min-w-9 sm:min-h-0 sm:min-w-0 items-center justify-center p-2 sm:p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-elevated cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${chat.title}`}
                        onClick={() => setDeleteTarget(chat)}
                        className="inline-flex min-h-9 min-w-9 sm:min-h-0 sm:min-w-0 items-center justify-center p-2 sm:p-1.5 rounded-lg text-ink-muted hover:text-danger hover:bg-danger-tint cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={Boolean(deleteTarget)}
        title="Delete conversation?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.title}" from chat history? This cannot be undone.`
            : undefined
        }
        onClose={() => setDeleteTarget(null)}
        maxWidthClass="max-w-sm"
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busyId !== null}
            onClick={() => void confirmDelete()}
          >
            {busyId ? 'Deleting...' : 'Delete'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
