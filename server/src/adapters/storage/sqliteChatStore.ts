import type { DatabaseSync } from 'node:sqlite';
import type {
  ChatConfigUpdate,
  ChatMessage,
  ChatMessageBlock,
  ChatSummary,
  ChatThread,
  ExecutionStep,
  PiThinkingLevel,
  RunStatus,
} from '@signature-harness/contracts';
import { NotFoundError } from '../../core/errors.js';
import type { ChatStorePort } from '../../core/ports/chatStorePort.js';

interface ChatRow {
  id: string;
  title: string;
  workspace_path: string;
  thinking_level: string;
  pi_session_file: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  chat_id: string;
  seq: number;
  role: 'user' | 'assistant';
  content: string;
  status: string | null;
  steps_json: string | null;
  blocks_json: string | null;
  error: string | null;
  created_at: string;
}

function mapMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    ...(row.status ? { status: row.status as RunStatus } : {}),
    ...(row.steps_json ? { steps: JSON.parse(row.steps_json) as ExecutionStep[] } : {}),
    ...(row.blocks_json ? { blocks: JSON.parse(row.blocks_json) as ChatMessageBlock[] } : {}),
    ...(row.error ? { error: row.error } : {}),
  };
}

export class SqliteChatStore implements ChatStorePort {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  listChats(): ChatSummary[] {
    const rows = this.db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*) FROM chat_messages m WHERE m.chat_id = c.id) AS message_count,
                COALESCE(
                  (SELECT m.content FROM chat_messages m WHERE m.chat_id = c.id ORDER BY m.seq DESC LIMIT 1),
                  ''
                ) AS preview
         FROM chats c
         ORDER BY c.updated_at DESC`,
      )
      .all() as unknown as Array<ChatRow & { message_count: number; preview: string }>;

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      workspacePath: row.workspace_path,
      thinkingLevel: row.thinking_level as PiThinkingLevel,
      updatedAt: row.updated_at,
      preview: row.preview,
      messageCount: row.message_count,
    }));
  }

  getChat(id: string): ChatThread | null {
    const row = this.db
      .prepare('SELECT * FROM chats WHERE id = ?')
      .get(id) as unknown as ChatRow | undefined;
    if (!row) return null;

    const msgRows = this.db
      .prepare('SELECT * FROM chat_messages WHERE chat_id = ? ORDER BY seq ASC')
      .all(id) as unknown as MessageRow[];

    return {
      id: row.id,
      title: row.title,
      workspacePath: row.workspace_path,
      thinkingLevel: row.thinking_level as PiThinkingLevel,
      ...(row.pi_session_file ? { piSessionFile: row.pi_session_file } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: msgRows.map(mapMessage),
    };
  }

  createChat(input: {
    id: string;
    title: string;
    workspacePath: string;
    thinkingLevel: PiThinkingLevel;
  }): ChatThread {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO chats (id, title, workspace_path, thinking_level, pi_session_file, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(input.id, input.title.trim(), input.workspacePath.trim(), input.thinkingLevel, now, now);
    return this.getChat(input.id)!;
  }

  updateChat(id: string, patch: ChatConfigUpdate & { piSessionFile?: string }): ChatThread {
    const existing = this.getChat(id);
    if (!existing) throw new NotFoundError(`Chat "${id}" not found.`);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE chats
         SET title = ?, workspace_path = ?, thinking_level = ?, pi_session_file = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.title !== undefined ? patch.title.trim() : existing.title,
        patch.workspacePath !== undefined ? patch.workspacePath.trim() : existing.workspacePath,
        patch.thinkingLevel !== undefined ? patch.thinkingLevel : existing.thinkingLevel,
        patch.piSessionFile !== undefined
          ? patch.piSessionFile
          : (existing.piSessionFile ?? null),
        now,
        id,
      );
    return this.getChat(id)!;
  }

  deleteChat(id: string): boolean {
    const res = this.db.prepare('DELETE FROM chats WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  appendMessage(chatId: string, message: ChatMessage): void {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM chat_messages WHERE chat_id = ?')
      .get(chatId) as { max_seq: number };
    const nextSeq = (row?.max_seq ?? 0) + 1;
    this.db
      .prepare(
        `INSERT INTO chat_messages (id, chat_id, seq, role, content, status, steps_json, blocks_json, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        message.id,
        chatId,
        nextSeq,
        message.role,
        message.content,
        message.status ?? null,
        message.steps ? JSON.stringify(message.steps) : null,
        message.blocks && message.blocks.length > 0 ? JSON.stringify(message.blocks) : null,
        message.error ?? null,
        message.createdAt,
      );
    this.db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(message.createdAt, chatId);
  }

  updateMessage(chatId: string, message: ChatMessage): void {
    this.db
      .prepare(
        `UPDATE chat_messages
         SET content = ?, status = ?, steps_json = ?, blocks_json = ?, error = ?
         WHERE id = ? AND chat_id = ?`,
      )
      .run(
        message.content,
        message.status ?? null,
        message.steps ? JSON.stringify(message.steps) : null,
        message.blocks && message.blocks.length > 0 ? JSON.stringify(message.blocks) : null,
        message.error ?? null,
        message.id,
        chatId,
      );
    this.db
      .prepare('UPDATE chats SET updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), chatId);
  }

  reconcileInterruptedRuns(reason: string): number {
    const res = this.db
      .prepare(
        `UPDATE chat_messages
         SET status = 'failed',
             error = CASE WHEN error IS NULL OR error = '' THEN ? ELSE error END
         WHERE status = 'streaming'`,
      )
      .run(reason);
    return Number(res.changes);
  }
}
