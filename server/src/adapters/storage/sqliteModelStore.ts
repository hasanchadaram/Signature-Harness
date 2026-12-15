import type { DatabaseSync } from 'node:sqlite';
import type {
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  ModelLaunchConfig,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
} from '@signature-harness/contracts';
import { ConflictError, NotFoundError } from '../../core/errors.js';
import type { ManagedProcessRecord, ModelStorePort } from '../../core/ports/modelStorePort.js';

interface BuildRow {
  id: string;
  name: string;
  runtime_type: string;
  executable_path: string;
  detected_version: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface ProfileRow {
  id: string;
  name: string;
  build_id: string;
  gguf_path: string;
  mmproj_path: string | null;
  config_json: string;
  created_at: string;
  updated_at: string;
}

function mapBuild(row: BuildRow): EngineBuild {
  return {
    id: row.id,
    name: row.name,
    runtimeType: row.runtime_type,
    executablePath: row.executable_path,
    ...(row.detected_version ? { detectedVersion: row.detected_version } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProfile(row: ProfileRow): ModelProfile {
  return {
    id: row.id,
    name: row.name,
    buildId: row.build_id,
    ggufPath: row.gguf_path,
    ...(row.mmproj_path ? { mmprojPath: row.mmproj_path } : {}),
    config: JSON.parse(row.config_json) as ModelLaunchConfig,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteModelStore implements ModelStorePort {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  listBuilds(): EngineBuild[] {
    const rows = this.db
      .prepare('SELECT * FROM engine_builds ORDER BY name COLLATE NOCASE ASC')
      .all() as unknown as BuildRow[];
    return rows.map(mapBuild);
  }

  getBuild(id: string): EngineBuild | null {
    const row = this.db
      .prepare('SELECT * FROM engine_builds WHERE id = ?')
      .get(id) as unknown as BuildRow | undefined;
    return row ? mapBuild(row) : null;
  }

  createBuild(id: string, input: EngineBuildCreate & { detectedVersion?: string }): EngineBuild {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO engine_builds (id, name, runtime_type, executable_path, detected_version, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.runtimeType ?? 'llama-cpp',
        input.executablePath.trim(),
        input.detectedVersion ?? null,
        input.notes?.trim() || null,
        now,
        now,
      );
    return this.getBuild(id)!;
  }

  updateBuild(id: string, patch: EngineBuildUpdate & { detectedVersion?: string }): EngineBuild {
    const existing = this.getBuild(id);
    if (!existing) throw new NotFoundError(`Build "${id}" not found.`);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE engine_builds
         SET name = ?, executable_path = ?, detected_version = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.executablePath !== undefined ? patch.executablePath.trim() : existing.executablePath,
        patch.detectedVersion !== undefined
          ? patch.detectedVersion
          : (existing.detectedVersion ?? null),
        patch.notes !== undefined ? (patch.notes.trim() || null) : (existing.notes ?? null),
        now,
        id,
      );
    return this.getBuild(id)!;
  }

  deleteBuild(id: string): boolean {
    const usage = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM model_profiles WHERE build_id = ?')
      .get(id) as { cnt: number };
    if ((usage?.cnt ?? 0) > 0) {
      throw new ConflictError(
        'Cannot delete build while model profiles reference it. Reassign or delete those profiles first.',
      );
    }
    const res = this.db.prepare('DELETE FROM engine_builds WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  listProfiles(): ModelProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM model_profiles ORDER BY name COLLATE NOCASE ASC')
      .all() as unknown as ProfileRow[];
    return rows.map(mapProfile);
  }

  getProfile(id: string): ModelProfile | null {
    const row = this.db
      .prepare('SELECT * FROM model_profiles WHERE id = ?')
      .get(id) as unknown as ProfileRow | undefined;
    return row ? mapProfile(row) : null;
  }

  createProfile(id: string, input: ModelProfileCreate): ModelProfile {
    if (!this.getBuild(input.buildId)) {
      throw new NotFoundError(`Build "${input.buildId}" not found.`);
    }
    const primaryPath = input.ggufPath?.trim() ?? '';
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO model_profiles (id, name, build_id, gguf_path, mmproj_path, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.buildId,
        primaryPath,
        input.mmprojPath?.trim() || null,
        JSON.stringify(input.config),
        now,
        now,
      );
    return this.getProfile(id)!;
  }

  updateProfile(id: string, patch: ModelProfileUpdate): ModelProfile {
    const existing = this.getProfile(id);
    if (!existing) throw new NotFoundError(`Model profile "${id}" not found.`);
    const nextBuildId = patch.buildId ?? existing.buildId;
    if (!this.getBuild(nextBuildId)) {
      throw new NotFoundError(`Build "${nextBuildId}" not found.`);
    }
    const nextMmproj =
      patch.mmprojPath === null
        ? null
        : patch.mmprojPath !== undefined
          ? (patch.mmprojPath.trim() || null)
          : (existing.mmprojPath ?? null);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE model_profiles
         SET name = ?, build_id = ?, gguf_path = ?, mmproj_path = ?, config_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        nextBuildId,
        patch.ggufPath !== undefined ? patch.ggufPath.trim() : existing.ggufPath,
        nextMmproj,
        JSON.stringify(patch.config ?? existing.config),
        now,
        id,
      );
    return this.getProfile(id)!;
  }

  deleteProfile(id: string): boolean {
    const res = this.db.prepare('DELETE FROM model_profiles WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  recordProcess(record: ManagedProcessRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO managed_processes (pid, kind, started_at) VALUES (?, ?, ?)`,
      )
      .run(record.pid, record.kind, record.startedAt);
  }

  removeProcess(pid: number): void {
    this.db.prepare('DELETE FROM managed_processes WHERE pid = ?').run(pid);
  }

  listProcesses(): ManagedProcessRecord[] {
    const rows = this.db
      .prepare('SELECT pid, kind, started_at FROM managed_processes')
      .all() as unknown as Array<{ pid: number; kind: string; started_at: string }>;
    return rows.map((r) => ({ pid: r.pid, kind: r.kind, startedAt: r.started_at }));
  }

  clearProcesses(): void {
    this.db.prepare('DELETE FROM managed_processes').run();
  }
}
