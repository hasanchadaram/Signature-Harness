import type { VramSnapshot } from '@/core/domain/vram';
import type {
  VramControlPort,
  VramSnapshotListener,
  VramTelemetryPort,
} from '@/core/ports/vramPort';
import type { HttpClient } from '@/adapters/transport/httpClient';
import type { WorkbenchWsClient } from '@/adapters/transport/wsClient';

/**
 * FastAPI REST + WebSocket adapter for live GPU VRAM telemetry and model unloading.
 */
export class ApiVramAdapter implements VramTelemetryPort, VramControlPort {
  private readonly http: HttpClient;
  private readonly ws: WorkbenchWsClient;
  private readonly listeners = new Set<VramSnapshotListener>();
  private wsUnsubscribe: (() => void) | null = null;

  constructor(http: HttpClient, ws: WorkbenchWsClient) {
    this.http = http;
    this.ws = ws;
  }

  getSnapshot(): Promise<VramSnapshot> {
    return this.http.get<VramSnapshot>('/vram');
  }

  subscribe(listener: VramSnapshotListener): () => void {
    this.listeners.add(listener);
    if (!this.wsUnsubscribe) {
      this.wsUnsubscribe = this.ws.subscribe((event) => {
        if (event.type === 'vram.snapshot') {
          this.emit(event.snapshot);
        }
      });
      void this.ws.send({ type: 'vram.subscribe' }).catch(() => {});
    }

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.wsUnsubscribe) {
        this.wsUnsubscribe();
        this.wsUnsubscribe = null;
      }
    };
  }

  async unloadModel(modelId: string): Promise<VramSnapshot> {
    const snapshot = await this.http.post<VramSnapshot>('/vram/unload', { modelId });
    this.emit(snapshot);
    return snapshot;
  }

  async unloadAllIdle(): Promise<VramSnapshot> {
    const snapshot = await this.http.post<VramSnapshot>('/vram/unload-idle');
    this.emit(snapshot);
    return snapshot;
  }

  private emit(snapshot: VramSnapshot): void {
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
