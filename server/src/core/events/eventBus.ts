import type { ActiveModelStatus, ModelLogEntry, VramSnapshot } from '@signature-harness/contracts';

export interface RuntimeEventMap {
  'model.state': { status: ActiveModelStatus };
  'model.log': { entry: ModelLogEntry };
  'vram.snapshot': { snapshot: VramSnapshot };
  'chat.busy_changed': { chatId: string; busy: boolean };
}

export type RuntimeEventKey = keyof RuntimeEventMap;
export type RuntimeEventListener<K extends RuntimeEventKey> = (payload: RuntimeEventMap[K]) => void;

/**
 * Strongly typed in-process event bus decoupling lifecycle producers from WS/session subscribers.
 */
export class RuntimeEventBus {
  private readonly listeners = new Map<RuntimeEventKey, Set<RuntimeEventListener<never>>>();

  on<K extends RuntimeEventKey>(event: K, listener: RuntimeEventListener<K>): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(listener as RuntimeEventListener<never>);
    return () => {
      bucket.delete(listener as RuntimeEventListener<never>);
    };
  }

  emit<K extends RuntimeEventKey>(event: K, payload: RuntimeEventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    for (const listener of Array.from(bucket)) {
      (listener as RuntimeEventListener<K>)(payload);
    }
  }
}
