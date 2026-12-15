import type { ChatStreamEvent, PiUiPromptResponse } from './chat.js';
import type { ActiveModelStatus, ModelLogEntry } from './models.js';
import type { VramSnapshot } from './vram.js';

export type WsClientCommand =
  | { type: 'chat.prompt'; chatId: string; content: string }
  | { type: 'chat.steer'; chatId: string; content: string }
  | { type: 'chat.follow_up'; chatId: string; content: string }
  | { type: 'chat.clear_queue'; chatId: string }
  | { type: 'chat.cancel'; chatId: string }
  | { type: 'chat.ui_response'; chatId: string; response: PiUiPromptResponse }
  | { type: 'models.subscribe' }
  | { type: 'models.subscribe_logs' }
  | { type: 'models.unsubscribe_logs' }
  | { type: 'vram.subscribe' }
  | { type: 'vram.unload'; modelId?: string };

export type WsServerEvent =
  | { type: 'chat.event'; event: ChatStreamEvent }
  | { type: 'models.state'; status: ActiveModelStatus }
  | { type: 'models.log'; entry: ModelLogEntry }
  | { type: 'vram.snapshot'; snapshot: VramSnapshot }
  | { type: 'error'; code: string; message: string };
