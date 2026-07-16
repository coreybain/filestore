import { and, desc, eq, gt, ilike, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { nanoid } from "nanoid";
import { Pool } from "pg";
import type { GroupInput } from "../shared/contracts.ts";
import type {
  Actor,
  ApiKeyRecord,
  ArtifactListFilter,
  ArtifactRecord,
  ArtifactUpdate,
  GroupRecord,
  NewArtifact,
  SessionRecord,
} from "./domain.ts";
import { normalizeGroupInput } from "./domain.ts";
import { adminSessions, apiKeys, artifactEvents, artifacts, groups } from "./schema.ts";

export interface Repository {
  health(): Promise<void>;
  withCleanupLock(task: () => Promise<void>): Promise<boolean>;
  findActiveApiKey(keyHash: string): Promise<ApiKeyRecord | null>;
  touchApiKey(id: string): Promise<void>;
  listApiKeys(): Promise<ApiKeyRecord[]>;
  createApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord>;
  revokeApiKey(id: string): Promise<ApiKeyRecord | null>;
  createSession(record: SessionRecord): Promise<void>;
  findSession(tokenHash: string, now: Date): Promise<SessionRecord | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<void>;
  listGroups(): Promise<GroupRecord[]>;
  getGroup(id: string): Promise<GroupRecord | null>;
  upsertGroup(input: GroupInput): Promise<GroupRecord>;
  updateGroup(
    id: string,
    values: { title?: string; externalUrl?: string | null },
  ): Promise<GroupRecord | null>;
  createArtifact(input: NewArtifact, actor: Actor): Promise<ArtifactRecord>;
  getArtifact(id: string): Promise<ArtifactRecord | null>;
  getArtifactByPublicId(publicId: string): Promise<ArtifactRecord | null>;
  listArtifacts(filter: ArtifactListFilter): Promise<ArtifactRecord[]>;
  updateArtifact(id: string, values: ArtifactUpdate, actor: Actor): Promise<ArtifactRecord | null>;
  completeArtifact(id: string, actor: Actor): Promise<ArtifactRecord | null>;
  setArchived(id: string, archived: boolean, actor: Actor): Promise<ArtifactRecord | null>;
  rejectArtifact(id: string, reason: string, actor: Actor): Promise<ArtifactRecord | null>;
  beginPurge(
    id: string,
    actor: Actor,
  ): Promise<{ artifact: ArtifactRecord; started: boolean } | null>;
  cancelPurge(id: string, actor: Actor): Promise<ArtifactRecord | null>;
  completePurge(id: string, actor: Actor): Promise<ArtifactRecord | null>;
  listPurging(limit: number): Promise<ArtifactRecord[]>;
  listExpiredPending(before: Date, limit: number): Promise<ArtifactRecord[]>;
}

type Database = NodePgDatabase<typeof import("./schema.ts")>;

function artifactEventValues(
  artifactId: string,
  eventType: string,
  actor: Actor,
  metadata: Record<string, unknown> = {},
) {
  return {
    id: nanoid(),
    artifactId,
    eventType,
    actorType: actor.type,
    actorId: actor.id,
    metadata,
  };
}

export function createDatabase(databaseUrl: string): { db: Database; pool: Pool } {
  const pool = new Pool({ connectionString: databaseUrl, max: 10 });
  return {
    db: drizzle(pool, { schema: { groups, apiKeys, adminSessions, artifacts, artifactEvents } }),
    pool,
  };
}

export class PgRepository implements Repository {
  constructor(
    private readonly db: Database,
    private readonly pool: Pool,
  ) {}

  async health(): Promise<void> {
    await this.db.execute(sql`select 1`);
  }

  async withCleanupLock(task: () => Promise<void>): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      const result = await client.query<{ acquired: boolean }>(
        "select pg_try_advisory_lock(hashtext('filestore_cleanup')) as acquired",
      );
      if (!result.rows[0]?.acquired) return false;
      try {
        await task();
      } finally {
        await client.query("select pg_advisory_unlock(hashtext('filestore_cleanup'))");
      }
      return true;
    } finally {
      client.release();
    }
  }

  async findActiveApiKey(keyHash: string): Promise<ApiKeyRecord | null> {
    const [row] = await this.db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);
    return row ?? null;
  }

  async touchApiKey(id: string): Promise<void> {
    await this.db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, id));
  }

  async listApiKeys(): Promise<ApiKeyRecord[]> {
    return this.db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
  }

  async createApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord> {
    const [created] = await this.db.insert(apiKeys).values(record).returning();
    if (!created) throw new Error("API key insert did not return a row");
    return created;
  }

  async revokeApiKey(id: string): Promise<ApiKeyRecord | null> {
    const [row] = await this.db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
      .returning();
    return row ?? null;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.db.insert(adminSessions).values(record);
  }

  async findSession(tokenHash: string, now: Date): Promise<SessionRecord | null> {
    const [row] = await this.db
      .select()
      .from(adminSessions)
      .where(and(eq(adminSessions.tokenHash, tokenHash), gt(adminSessions.expiresAt, now)))
      .limit(1);
    return row ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.delete(adminSessions).where(eq(adminSessions.tokenHash, tokenHash));
  }

  async deleteExpiredSessions(now: Date): Promise<void> {
    await this.db.delete(adminSessions).where(lt(adminSessions.expiresAt, now));
  }

  async listGroups(): Promise<GroupRecord[]> {
    const rows = await this.db
      .select({ group: groups, count: sql<number>`count(${artifacts.id})::int` })
      .from(groups)
      .leftJoin(
        artifacts,
        and(
          eq(artifacts.groupId, groups.id),
          eq(artifacts.status, "ready"),
          isNull(artifacts.archivedAt),
        ),
      )
      .groupBy(groups.id)
      .orderBy(desc(groups.updatedAt));
    return rows.map(({ group, count }) => ({ ...group, artifactCount: count }));
  }

  async getGroup(id: string): Promise<GroupRecord | null> {
    const [row] = await this.db
      .select({ group: groups, count: sql<number>`count(${artifacts.id})::int` })
      .from(groups)
      .leftJoin(
        artifacts,
        and(
          eq(artifacts.groupId, groups.id),
          eq(artifacts.status, "ready"),
          isNull(artifacts.archivedAt),
        ),
      )
      .where(eq(groups.id, id))
      .groupBy(groups.id)
      .limit(1);
    return row ? { ...row.group, artifactCount: row.count } : null;
  }

  async upsertGroup(input: GroupInput): Promise<GroupRecord> {
    const values = { id: nanoid(), ...normalizeGroupInput(input), updatedAt: new Date() };
    const [row] =
      input.kind === "pull_request"
        ? await this.db
            .insert(groups)
            .values(values)
            .onConflictDoUpdate({
              target: [groups.repositoryOwner, groups.repositoryName, groups.pullRequestNumber],
              targetWhere: sql`${groups.kind} = 'pull_request'`,
              set: { title: input.title, externalUrl: input.externalUrl, updatedAt: new Date() },
            })
            .returning()
        : await this.db.insert(groups).values(values).returning();
    if (!row) throw new Error("Group insert did not return a row");
    return { ...row, artifactCount: 0 };
  }

  async updateGroup(
    id: string,
    values: { title?: string; externalUrl?: string | null },
  ): Promise<GroupRecord | null> {
    const [row] = await this.db
      .update(groups)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(groups.id, id))
      .returning();
    return row ? { ...row, artifactCount: (await this.getGroup(id))?.artifactCount ?? 0 } : null;
  }

  private async hydrate(row: typeof artifacts.$inferSelect): Promise<ArtifactRecord> {
    return { ...row, group: row.groupId ? await this.getGroup(row.groupId) : null };
  }

  private async event(
    artifactId: string,
    eventType: string,
    actor: Actor,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await this.db
      .insert(artifactEvents)
      .values(artifactEventValues(artifactId, eventType, actor, metadata));
  }

  async createArtifact(input: NewArtifact, actor: Actor): Promise<ArtifactRecord> {
    const [row] = await this.db.insert(artifacts).values(input).returning();
    if (!row) throw new Error("Artifact insert did not return a row");
    await this.event(row.id, "upload_initiated", actor);
    return this.hydrate(row);
  }

  async getArtifact(id: string): Promise<ArtifactRecord | null> {
    const [row] = await this.db.select().from(artifacts).where(eq(artifacts.id, id)).limit(1);
    return row ? this.hydrate(row) : null;
  }

  async getArtifactByPublicId(publicId: string): Promise<ArtifactRecord | null> {
    const [row] = await this.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.publicId, publicId))
      .limit(1);
    return row ? this.hydrate(row) : null;
  }

  async listArtifacts(filter: ArtifactListFilter): Promise<ArtifactRecord[]> {
    const conditions = [ne(artifacts.status, "purged")];
    if (!filter.includeArchived) conditions.push(isNull(artifacts.archivedAt));
    if (filter.inbox) conditions.push(isNull(artifacts.groupId));
    if (filter.groupId) conditions.push(eq(artifacts.groupId, filter.groupId));
    if (filter.search) {
      const search = `%${filter.search}%`;
      const searchCondition = or(
        ilike(artifacts.displayName, search),
        ilike(artifacts.originalFilename, search),
        ilike(artifacts.description, search),
      );
      if (searchCondition) conditions.push(searchCondition);
    }
    const rows = await this.db
      .select()
      .from(artifacts)
      .where(and(...conditions))
      .orderBy(desc(artifacts.createdAt))
      .limit(filter.limit)
      .offset(filter.offset);
    return Promise.all(rows.map((row) => this.hydrate(row)));
  }

  async updateArtifact(
    id: string,
    values: ArtifactUpdate,
    actor: Actor,
  ): Promise<ArtifactRecord | null> {
    const [row] = await this.db
      .update(artifacts)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(artifacts.id, id), ne(artifacts.status, "purged")))
      .returning();
    if (!row) return null;
    await this.event(id, "metadata_updated", actor, { ...values });
    return this.hydrate(row);
  }

  async completeArtifact(id: string, actor: Actor): Promise<ArtifactRecord | null> {
    const now = new Date();
    const [row] = await this.db
      .update(artifacts)
      .set({ status: "ready", completedAt: now, updatedAt: now })
      .where(
        and(
          eq(artifacts.id, id),
          eq(artifacts.status, "pending"),
          gt(artifacts.uploadExpiresAt, now),
        ),
      )
      .returning();
    if (!row) return null;
    await this.event(id, "upload_completed", actor);
    return this.hydrate(row);
  }

  async setArchived(id: string, archived: boolean, actor: Actor): Promise<ArtifactRecord | null> {
    const [row] = await this.db
      .update(artifacts)
      .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
      .where(and(eq(artifacts.id, id), eq(artifacts.status, "ready")))
      .returning();
    if (!row) return null;
    await this.event(id, archived ? "archived" : "restored", actor);
    return this.hydrate(row);
  }

  async rejectArtifact(id: string, reason: string, actor: Actor): Promise<ArtifactRecord | null> {
    const [row] = await this.db
      .update(artifacts)
      .set({ status: "rejected", rejectionReason: reason, updatedAt: new Date() })
      .where(and(eq(artifacts.id, id), eq(artifacts.status, "pending")))
      .returning();
    if (!row) return null;
    await this.event(id, "upload_rejected", actor, { reason });
    return this.hydrate(row);
  }

  async beginPurge(
    id: string,
    actor: Actor,
  ): Promise<{ artifact: ArtifactRecord; started: boolean } | null> {
    const result = await this.db.transaction(async (tx) => {
      const [started] = await tx
        .update(artifacts)
        .set({ status: "purging", updatedAt: new Date() })
        .where(
          and(eq(artifacts.id, id), eq(artifacts.status, "ready"), isNotNull(artifacts.archivedAt)),
        )
        .returning();
      if (started) {
        await tx.insert(artifactEvents).values(artifactEventValues(id, "purge_started", actor));
        return { row: started, started: true };
      }
      const [resumed] = await tx
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.id, id), eq(artifacts.status, "purging")))
        .limit(1);
      return resumed ? { row: resumed, started: false } : null;
    });
    if (!result) return null;
    return { artifact: await this.hydrate(result.row), started: result.started };
  }

  async cancelPurge(id: string, actor: Actor): Promise<ArtifactRecord | null> {
    const row = await this.db.transaction(async (tx) => {
      const [cancelled] = await tx
        .update(artifacts)
        .set({ status: "ready", updatedAt: new Date() })
        .where(and(eq(artifacts.id, id), eq(artifacts.status, "purging")))
        .returning();
      if (!cancelled) return null;
      await tx.insert(artifactEvents).values(artifactEventValues(id, "purge_failed", actor));
      return cancelled;
    });
    if (!row) return null;
    return this.hydrate(row);
  }

  async completePurge(id: string, actor: Actor): Promise<ArtifactRecord | null> {
    const now = new Date();
    const row = await this.db.transaction(async (tx) => {
      const [completed] = await tx
        .update(artifacts)
        .set({ status: "purged", purgedAt: now, updatedAt: now })
        .where(and(eq(artifacts.id, id), eq(artifacts.status, "purging")))
        .returning();
      if (!completed) return null;
      await tx.insert(artifactEvents).values(artifactEventValues(id, "purged", actor));
      return completed;
    });
    if (!row) return null;
    return this.hydrate(row);
  }

  async listPurging(limit: number): Promise<ArtifactRecord[]> {
    const rows = await this.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.status, "purging"))
      .orderBy(artifacts.updatedAt)
      .limit(limit);
    return Promise.all(rows.map((row) => this.hydrate(row)));
  }

  async listExpiredPending(before: Date, limit: number): Promise<ArtifactRecord[]> {
    const rows = await this.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.status, "pending"), lt(artifacts.uploadExpiresAt, before)))
      .limit(limit);
    return Promise.all(rows.map((row) => this.hydrate(row)));
  }
}
