import type { Config } from "../../src/server/config.ts";
import type {
  Actor,
  ApiKeyRecord,
  ArtifactListFilter,
  ArtifactRecord,
  ArtifactUpdate,
  GroupRecord,
  NewArtifact,
  SessionRecord,
} from "../../src/server/domain.ts";
import type { Repository } from "../../src/server/repository.ts";
import type { Storage, StoredObject, UploadTarget } from "../../src/server/storage.ts";
import type { GroupInput } from "../../src/shared/contracts.ts";

export const testConfig: Config = {
  PORT: 8080,
  DATABASE_URL: "postgres://test",
  FILESTORE_PUBLIC_BASE_URL: "https://files.test",
  FILESTORE_ADMIN_PASSWORD_HASH: "test-hash",
  FILESTORE_SESSION_TTL_SECONDS: 3600,
  MAX_FILE_BYTES: 524_288_000,
  SIGNED_UPLOAD_TTL_SECONDS: 3600,
  SIGNED_DOWNLOAD_TTL_SECONDS: 900,
  AWS_ENDPOINT_URL: "https://s3.test",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_S3_BUCKET_NAME: "test",
  AWS_DEFAULT_REGION: "auto",
  AWS_S3_URL_STYLE: "path",
  TRUST_PROXY: 0,
};

export class MemoryRepository implements Repository {
  keys: ApiKeyRecord[] = [];
  sessions: SessionRecord[] = [];
  groups: GroupRecord[] = [];
  artifacts: ArtifactRecord[] = [];
  events: Array<{ artifactId: string; eventType: string; actor: Actor }> = [];

  async health() {}
  async withCleanupLock(task: () => Promise<void>) {
    await task();
    return true;
  }
  async findActiveApiKey(keyHash: string) {
    return this.keys.find((key) => key.keyHash === keyHash && !key.revokedAt) ?? null;
  }
  async touchApiKey(id: string) {
    const key = this.keys.find((item) => item.id === id);
    if (key) key.lastUsedAt = new Date();
  }
  async listApiKeys() {
    return this.keys;
  }
  async createApiKey(record: ApiKeyRecord) {
    this.keys.push(record);
    return record;
  }
  async revokeApiKey(id: string) {
    const key = this.keys.find((item) => item.id === id && !item.revokedAt);
    if (!key) return null;
    key.revokedAt = new Date();
    return key;
  }
  async createSession(record: SessionRecord) {
    this.sessions.push(record);
  }
  async findSession(tokenHash: string, now: Date) {
    return (
      this.sessions.find((session) => session.tokenHash === tokenHash && session.expiresAt > now) ??
      null
    );
  }
  async deleteSession(tokenHash: string) {
    this.sessions = this.sessions.filter((session) => session.tokenHash !== tokenHash);
  }
  async deleteExpiredSessions(now: Date) {
    this.sessions = this.sessions.filter((session) => session.expiresAt > now);
  }
  async listGroups() {
    return this.groups;
  }
  async getGroup(id: string) {
    return this.groups.find((group) => group.id === id) ?? null;
  }
  async upsertGroup(input: GroupInput) {
    if (input.kind === "pull_request") {
      const found = this.groups.find(
        (group) =>
          group.kind === input.kind &&
          group.repositoryOwner === input.repositoryOwner &&
          group.repositoryName === input.repositoryName &&
          group.pullRequestNumber === input.pullRequestNumber,
      );
      if (found) return found;
    }
    const now = new Date();
    const group: GroupRecord = {
      id: `group-${this.groups.length + 1}`,
      kind: input.kind,
      title: input.title,
      externalUrl: input.externalUrl ?? null,
      repositoryOwner: input.kind === "pull_request" ? input.repositoryOwner : null,
      repositoryName: input.kind === "pull_request" ? input.repositoryName : null,
      pullRequestNumber: input.kind === "pull_request" ? input.pullRequestNumber : null,
      createdAt: now,
      updatedAt: now,
      artifactCount: 0,
    };
    this.groups.push(group);
    return group;
  }
  async updateGroup(id: string, values: { title?: string; externalUrl?: string | null }) {
    const group = await this.getGroup(id);
    if (!group) return null;
    Object.assign(group, values, { updatedAt: new Date() });
    return group;
  }
  private group(id: string | null) {
    return id ? (this.groups.find((group) => group.id === id) ?? null) : null;
  }
  async createArtifact(input: NewArtifact, _actor: Actor) {
    const now = new Date();
    const artifact: ArtifactRecord = {
      ...input,
      group: this.group(input.groupId),
      status: "pending",
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      archivedAt: null,
      purgedAt: null,
    };
    this.artifacts.push(artifact);
    return artifact;
  }
  async getArtifact(id: string) {
    return this.artifacts.find((artifact) => artifact.id === id) ?? null;
  }
  async getArtifactByPublicId(publicId: string) {
    return this.artifacts.find((artifact) => artifact.publicId === publicId) ?? null;
  }
  async listArtifacts(filter: ArtifactListFilter) {
    return this.artifacts.filter(
      (artifact) =>
        artifact.status !== "purged" &&
        (filter.includeArchived || !artifact.archivedAt) &&
        (!filter.inbox || !artifact.groupId) &&
        (!filter.groupId || artifact.groupId === filter.groupId) &&
        (!filter.search ||
          `${artifact.displayName} ${artifact.originalFilename} ${artifact.description}`.includes(
            filter.search,
          )),
    );
  }
  async updateArtifact(id: string, values: ArtifactUpdate, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (!artifact || artifact.status === "purged") return null;
    Object.assign(artifact, values, {
      group: this.group(values.groupId === undefined ? artifact.groupId : values.groupId),
    });
    return artifact;
  }
  async completeArtifact(id: string, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (artifact?.status !== "pending") return null;
    if (artifact.uploadExpiresAt <= new Date()) return null;
    artifact.status = "ready";
    artifact.completedAt = new Date();
    return artifact;
  }
  async setArchived(id: string, archived: boolean, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (artifact?.status !== "ready") return null;
    artifact.archivedAt = archived ? new Date() : null;
    return artifact;
  }
  async rejectArtifact(id: string, reason: string, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (artifact?.status !== "pending") return null;
    artifact.status = "rejected";
    artifact.rejectionReason = reason;
    return artifact;
  }
  async beginPurge(id: string, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (artifact?.status === "purging") return { artifact, started: false };
    if (artifact?.status !== "ready" || !artifact.archivedAt) return null;
    artifact.status = "purging";
    this.events.push({ artifactId: id, eventType: "purge_started", actor: _actor });
    return { artifact, started: true };
  }
  async cancelPurge(id: string, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (artifact?.status !== "purging") return null;
    artifact.status = "ready";
    this.events.push({ artifactId: id, eventType: "purge_failed", actor: _actor });
    return artifact;
  }
  async completePurge(id: string, _actor: Actor) {
    const artifact = await this.getArtifact(id);
    if (artifact?.status !== "purging") return null;
    artifact.status = "purged";
    artifact.purgedAt = new Date();
    this.events.push({ artifactId: id, eventType: "purged", actor: _actor });
    return artifact;
  }
  async listPurging(limit: number) {
    return this.artifacts.filter((artifact) => artifact.status === "purging").slice(0, limit);
  }
  async listExpiredPending(before: Date, limit: number) {
    return this.artifacts
      .filter((artifact) => artifact.status === "pending" && artifact.uploadExpiresAt < before)
      .slice(0, limit);
  }
}

export class MemoryStorage implements Storage {
  objects = new Map<
    string,
    { metadata: StoredObject; prefix: Uint8Array; content?: Uint8Array; chunkSize?: number }
  >();
  deleted: string[] = [];
  deleteError: Error | null = null;
  async createUploadTarget(input: { key: string }): Promise<UploadTarget> {
    return { url: `https://storage.test/${input.key}`, headers: {} };
  }
  async head(key: string) {
    return this.objects.get(key)?.metadata ?? null;
  }
  async readPrefix(key: string, bytes: number) {
    return this.objects.get(key)?.prefix.slice(0, bytes) ?? new Uint8Array();
  }
  async *readChunks(key: string) {
    const object = this.objects.get(key);
    if (!object) return;
    const content = object.content ?? object.prefix;
    const chunkSize = object.chunkSize ?? (content.length || 1);
    for (let offset = 0; offset < content.length; offset += chunkSize) {
      yield content.slice(offset, offset + chunkSize);
    }
  }
  async createDownloadUrl(input: { key: string }) {
    return `https://storage.test/download/${input.key}`;
  }
  async delete(key: string) {
    if (this.deleteError) throw this.deleteError;
    this.objects.delete(key);
    this.deleted.push(key);
  }
}
