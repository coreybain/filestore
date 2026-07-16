import { nanoid } from "nanoid";
import type {
  ArtifactSummary,
  UploadCompleteResponse,
  UploadInitiateResponse,
} from "../shared/contracts.ts";
import type { Config } from "./config.ts";
import type { Actor, ArtifactListFilter, ArtifactRecord, ArtifactUpdate } from "./domain.ts";
import { artifactSummary } from "./domain.ts";
import { AppError, notFound } from "./errors.ts";
import type { Repository } from "./repository.ts";
import type { Storage } from "./storage.ts";
import { validateStoredPrefix, validateTextChunks, validateUploadRequest } from "./validation.ts";

export class FileStoreService {
  constructor(
    private readonly repo: Repository,
    private readonly storage: Storage,
    private readonly config: Config,
  ) {}

  summary(record: ArtifactRecord): ArtifactSummary {
    return artifactSummary(record, this.config.FILESTORE_PUBLIC_BASE_URL);
  }

  async initiate(body: unknown, actor: Actor): Promise<UploadInitiateResponse> {
    const input = validateUploadRequest(body, this.config.MAX_FILE_BYTES);
    const group = input.group ? await this.repo.upsertGroup(input.group) : null;
    const id = nanoid();
    const publicId = nanoid(24);
    const storageKey = `artifacts/${publicId}/${encodeURIComponent(input.filename)}`;
    const expiresAt = new Date(Date.now() + this.config.SIGNED_UPLOAD_TTL_SECONDS * 1000);
    await this.repo.createArtifact(
      {
        id,
        publicId,
        storageKey,
        originalFilename: input.filename,
        displayName: input.displayName ?? input.filename,
        description: input.description ?? null,
        mimeType: input.mimeType,
        kind: input.kind,
        sizeBytes: input.sizeBytes,
        sha256: input.sha256,
        groupId: group?.id ?? null,
        uploadedByKeyId: actor.type === "agent" ? actor.id : null,
        uploadedByKeyName: actor.name,
        gitBranch: input.git?.branch ?? null,
        gitCommitSha: input.git?.commitSha ?? null,
        uploadExpiresAt: expiresAt,
      },
      actor,
    );
    const target = await this.storage.createUploadTarget({
      key: storageKey,
      contentType: input.mimeType,
      sizeBytes: input.sizeBytes,
      sha256Hex: input.sha256,
      expiresIn: this.config.SIGNED_UPLOAD_TTL_SECONDS,
    });
    return {
      artifactId: id,
      uploadUrl: target.url,
      uploadHeaders: target.headers,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async complete(id: string, actor: Actor): Promise<UploadCompleteResponse> {
    const artifact = await this.repo.getArtifact(id);
    if (!artifact) throw notFound("Artifact");
    if (artifact.status === "ready") return this.completeResponse(artifact);
    if (artifact.status !== "pending")
      throw new AppError(
        409,
        "invalid_artifact_state",
        "Artifact is not awaiting upload completion",
      );
    if (artifact.uploadExpiresAt <= new Date()) {
      await this.rejectAndDelete(artifact, "Upload intent expired", actor);
      throw new AppError(410, "upload_expired", "Upload intent has expired");
    }
    const object = await this.storage.head(artifact.storageKey);
    if (!object) throw new AppError(409, "upload_missing", "No uploaded object was found");
    try {
      if (object.sizeBytes !== artifact.sizeBytes) {
        throw new AppError(
          422,
          "size_mismatch",
          "Uploaded object size does not match the initiated upload",
        );
      }
      if (object.contentType && object.contentType.toLowerCase() !== artifact.mimeType) {
        throw new AppError(
          422,
          "mime_mismatch",
          "Uploaded object MIME type does not match the initiated upload",
        );
      }
      if (!object.sha256 || object.sha256.toLowerCase() !== artifact.sha256) {
        throw new AppError(
          422,
          "checksum_mismatch",
          "Uploaded object checksum is missing or does not match the initiated upload",
        );
      }
      const prefix = await this.storage.readPrefix(
        artifact.storageKey,
        Math.min(8192, artifact.sizeBytes),
      );
      await validateStoredPrefix(artifact.originalFilename, artifact.mimeType, prefix);
      if (artifact.kind === "text") {
        await validateTextChunks(this.storage.readChunks(artifact.storageKey));
      }
    } catch (error) {
      if (error instanceof AppError) await this.rejectAndDelete(artifact, error.message, actor);
      throw error;
    }
    const completed = await this.repo.completeArtifact(id, actor);
    if (!completed)
      throw new AppError(409, "completion_conflict", "Artifact could not be completed");
    return this.completeResponse(completed);
  }

  private async rejectAndDelete(
    artifact: ArtifactRecord,
    reason: string,
    actor: Actor,
  ): Promise<void> {
    await this.repo.rejectArtifact(artifact.id, reason, actor);
    await this.storage.delete(artifact.storageKey).catch(() => undefined);
  }

  private completeResponse(artifact: ArtifactRecord): UploadCompleteResponse {
    const summary = this.summary(artifact);
    const label = summary.displayName.replaceAll("[", "").replaceAll("]", "");
    const markdown =
      summary.kind === "image"
        ? `![${label}](${summary.publicUrl})`
        : `[${label}](${summary.publicUrl})`;
    return { artifact: summary, markdown };
  }

  async list(filter: ArtifactListFilter): Promise<ArtifactSummary[]> {
    return (await this.repo.listArtifacts(filter)).map((artifact) => this.summary(artifact));
  }

  async get(id: string): Promise<ArtifactSummary> {
    const artifact = await this.repo.getArtifact(id);
    if (!artifact) throw notFound("Artifact");
    return this.summary(artifact);
  }

  async textPreview(id: string): Promise<{ content: Uint8Array; mimeType: string }> {
    const artifact = await this.repo.getArtifact(id);
    if (!artifact) throw notFound("Artifact");
    if (artifact.status !== "ready" || artifact.kind !== "text") {
      throw new AppError(409, "preview_unavailable", "A text preview is not available");
    }
    return {
      content: await this.storage.readPrefix(
        artifact.storageKey,
        Math.min(100_000, artifact.sizeBytes),
      ),
      mimeType: artifact.mimeType,
    };
  }

  async update(id: string, values: ArtifactUpdate, actor: Actor): Promise<ArtifactSummary> {
    if (values.groupId && !(await this.repo.getGroup(values.groupId)))
      throw new AppError(400, "invalid_group", "Group was not found");
    const artifact = await this.repo.updateArtifact(id, values, actor);
    if (!artifact) throw notFound("Artifact");
    return this.summary(artifact);
  }

  async setArchived(id: string, archived: boolean, actor: Actor): Promise<ArtifactSummary> {
    const artifact = await this.repo.setArchived(id, archived, actor);
    if (!artifact)
      throw new AppError(
        409,
        "invalid_artifact_state",
        "Only ready artifacts can be archived or restored",
      );
    return this.summary(artifact);
  }

  async purge(id: string, actor: Actor): Promise<ArtifactSummary> {
    const purge = await this.repo.beginPurge(id, actor);
    if (!purge)
      throw new AppError(
        409,
        "invalid_artifact_state",
        "Only archived artifacts can be permanently purged",
      );
    try {
      await this.storage.delete(purge.artifact.storageKey);
    } catch (error) {
      if (purge.started) await this.repo.cancelPurge(id, actor).catch(() => undefined);
      throw error;
    }
    const purged = await this.repo.completePurge(id, actor);
    if (!purged) throw new AppError(409, "purge_conflict", "Artifact purge could not be finalized");
    return this.summary(purged);
  }

  async publicUrl(
    publicId: string,
  ): Promise<{ status: "redirect"; url: string } | { status: "gone" }> {
    const artifact = await this.repo.getArtifactByPublicId(publicId);
    if (!artifact) throw notFound("Artifact");
    if (artifact.status === "purged" || artifact.status === "purging") return { status: "gone" };
    if (artifact.status !== "ready") throw notFound("Artifact");
    return {
      status: "redirect",
      url: await this.storage.createDownloadUrl({
        key: artifact.storageKey,
        filename: artifact.originalFilename,
        contentType: artifact.mimeType,
        expiresIn: this.config.SIGNED_DOWNLOAD_TTL_SECONDS,
      }),
    };
  }

  async cleanup(now = new Date()): Promise<number> {
    let count = 0;
    await this.repo.withCleanupLock(async () => {
      const expired = await this.repo.listExpiredPending(now, 100);
      const purging = await this.repo.listPurging(100);
      const system: Actor = { type: "system", id: "system", name: "System" };
      for (const artifact of expired)
        await this.rejectAndDelete(artifact, "Upload intent expired", system);
      for (const artifact of purging) {
        try {
          await this.storage.delete(artifact.storageKey);
          await this.repo.completePurge(artifact.id, system);
          count += 1;
        } catch {
          // Leave the tombstone in purging state so the next cleanup pass can retry safely.
        }
      }
      await this.repo.deleteExpiredSessions(now);
      count += expired.length;
    });
    return count;
  }
}
