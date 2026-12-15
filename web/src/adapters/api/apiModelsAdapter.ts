import type {
  ActiveModelStatus,
  BasaltConfigInspection,
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  ModelLogEntry,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
  ModelScanResult,
} from '@/core/domain/models';
import type {
  ModelCatalogPort,
  ModelHints,
  ModelLifecyclePort,
  ModelLogListener,
  ModelStatusListener,
} from '@/core/ports/modelsPort';
import type { HttpClient } from '@/adapters/transport/httpClient';
import type { WorkbenchWsClient } from '@/adapters/transport/wsClient';

export class ApiModelsAdapter implements ModelCatalogPort, ModelLifecyclePort {
  private readonly http: HttpClient;
  private readonly ws: WorkbenchWsClient;
  private readonly statusListeners = new Set<ModelStatusListener>();
  private readonly logListeners = new Set<ModelLogListener>();
  private wsUnsubscribe: (() => void) | null = null;
  private statusSubscribed = false;
  private logsSubscribed = false;

  constructor(http: HttpClient, ws: WorkbenchWsClient) {
    this.http = http;
    this.ws = ws;
  }

  listBuilds(): Promise<EngineBuild[]> {
    return this.http.get<EngineBuild[]>('/builds');
  }

  createBuild(input: EngineBuildCreate): Promise<EngineBuild> {
    return this.http.post<EngineBuild>('/builds', input);
  }

  updateBuild(id: string, patch: EngineBuildUpdate): Promise<EngineBuild> {
    return this.http.patch<EngineBuild>(`/builds/${encodeURIComponent(id)}`, patch);
  }

  deleteBuild(id: string): Promise<void> {
    return this.http.delete(`/builds/${encodeURIComponent(id)}`);
  }

  listProfiles(): Promise<ModelProfile[]> {
    return this.http.get<ModelProfile[]>('/models/profiles');
  }

  createProfile(input: ModelProfileCreate): Promise<ModelProfile> {
    return this.http.post<ModelProfile>('/models/profiles', input);
  }

  updateProfile(id: string, patch: ModelProfileUpdate): Promise<ModelProfile> {
    return this.http.patch<ModelProfile>(`/models/profiles/${encodeURIComponent(id)}`, patch);
  }

  duplicateProfile(id: string, name?: string): Promise<ModelProfile> {
    return this.http.post<ModelProfile>(
      `/models/profiles/${encodeURIComponent(id)}/duplicate`,
      name ? { name } : {},
    );
  }

  deleteProfile(id: string): Promise<void> {
    return this.http.delete(`/models/profiles/${encodeURIComponent(id)}`);
  }

  scanDirectory(directory: string): Promise<ModelScanResult> {
    return this.http.post<ModelScanResult>('/models/scan', { directory });
  }

  inspectBasaltConfig(configPath: string): Promise<BasaltConfigInspection> {
    return this.http.post<BasaltConfigInspection>('/models/basalt/inspect-config', { configPath });
  }

  getHints(): Promise<ModelHints> {
    return this.http.get<ModelHints>('/models/hints');
  }

  getStatus(): Promise<{ status: ActiveModelStatus; logs: ModelLogEntry[] }> {
    return this.http.get<{ status: ActiveModelStatus; logs: ModelLogEntry[] }>('/models/status');
  }

  async loadProfile(profileId: string): Promise<ActiveModelStatus> {
    const status = await this.http.post<ActiveModelStatus>('/models/load', { profileId });
    this.emitStatus(status);
    return status;
  }

  async unloadActive(): Promise<ActiveModelStatus> {
    const status = await this.http.post<ActiveModelStatus>('/models/unload');
    this.emitStatus(status);
    return status;
  }

  subscribeStatus(listener: ModelStatusListener): () => void {
    this.statusListeners.add(listener);
    this.ensureWsListener();
    if (!this.statusSubscribed) {
      this.statusSubscribed = true;
      void this.ws.send({ type: 'models.subscribe' }).catch(() => {});
    }
    return () => {
      this.statusListeners.delete(listener);
      if (this.statusListeners.size === 0) {
        this.statusSubscribed = false;
      }
      this.maybeTeardownWs();
    };
  }

  subscribeLogs(listener: ModelLogListener): () => void {
    this.logListeners.add(listener);
    this.ensureWsListener();
    if (!this.logsSubscribed) {
      this.logsSubscribed = true;
      void this.ws.send({ type: 'models.subscribe_logs' }).catch(() => {});
    }
    return () => {
      this.logListeners.delete(listener);
      if (this.logListeners.size === 0 && this.logsSubscribed) {
        this.logsSubscribed = false;
        if (this.ws.isConnected()) {
          void this.ws.send({ type: 'models.unsubscribe_logs' }).catch(() => {});
        }
      }
      this.maybeTeardownWs();
    };
  }

  private ensureWsListener(): void {
    if (this.wsUnsubscribe) return;
    this.wsUnsubscribe = this.ws.subscribe((event) => {
      if (event.type === 'models.state') {
        this.emitStatus(event.status);
      } else if (event.type === 'models.log') {
        for (const listener of this.logListeners) {
          listener(event.entry);
        }
      }
    });
  }

  private maybeTeardownWs(): void {
    if (this.statusListeners.size === 0 && this.logListeners.size === 0 && this.wsUnsubscribe) {
      this.wsUnsubscribe();
      this.wsUnsubscribe = null;
    }
  }

  private emitStatus(status: ActiveModelStatus): void {
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }
}
