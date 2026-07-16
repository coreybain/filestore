import { describe, expect, test } from "bun:test";
import type { Actor } from "../../src/server/domain.ts";
import { AppError } from "../../src/server/errors.ts";
import { FileStoreService } from "../../src/server/service.ts";
import { MemoryRepository, MemoryStorage, testConfig } from "./fakes.ts";

const actor: Actor = { type: "agent", id: "key-1", name: "Codex" };
const request = {
  filename: "proof.txt",
  mimeType: "text/plain",
  sizeBytes: 5,
  sha256: "a".repeat(64),
};

describe("FileStoreService", () => {
  test("initiates and completes an immutable public artifact", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    const initiated = await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    storage.objects.set(artifact.storageKey, {
      metadata: { sizeBytes: 5, contentType: "text/plain", sha256: "a".repeat(64) },
      prefix: new TextEncoder().encode("hello"),
    });
    const completed = await service.complete(initiated.artifactId, actor);
    expect(completed.artifact.status).toBe("ready");
    expect(completed.artifact.publicUrl).toContain(`/f/${artifact.publicId}/proof.txt`);
    expect(completed.markdown).toBe(`[proof.txt](${completed.artifact.publicUrl})`);
    expect(await service.complete(initiated.artifactId, actor)).toEqual(completed);
  });

  test("rejects and deletes a mismatched upload", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    const initiated = await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    storage.objects.set(artifact.storageKey, {
      metadata: { sizeBytes: 4, contentType: "text/plain", sha256: "a".repeat(64) },
      prefix: new TextEncoder().encode("nope"),
    });
    await expect(service.complete(initiated.artifactId, actor)).rejects.toBeInstanceOf(AppError);
    expect(artifact.status).toBe("rejected");
    expect(storage.deleted).toContain(artifact.storageKey);
  });

  test("rejects an upload whose stored checksum metadata is missing", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    const initiated = await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    storage.objects.set(artifact.storageKey, {
      metadata: { sizeBytes: 5, contentType: "text/plain", sha256: null },
      prefix: new TextEncoder().encode("hello"),
    });

    await expect(service.complete(initiated.artifactId, actor)).rejects.toMatchObject({
      code: "checksum_mismatch",
    });
    expect(artifact.status).toBe("rejected");
    expect(storage.deleted).toContain(artifact.storageKey);
  });

  test("streams the entire text object and rejects invalid bytes beyond the magic prefix", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    const content = new Uint8Array(9001).fill(0x61);
    content[9000] = 0xff;
    const initiated = await service.initiate({ ...request, sizeBytes: content.length }, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    storage.objects.set(artifact.storageKey, {
      metadata: {
        sizeBytes: content.length,
        contentType: "text/plain",
        sha256: "a".repeat(64),
      },
      prefix: content.slice(0, 8192),
      content,
      chunkSize: 1024,
    });

    await expect(service.complete(initiated.artifactId, actor)).rejects.toMatchObject({
      code: "invalid_text_encoding",
    });
    expect(artifact.status).toBe("rejected");
    expect(storage.deleted).toContain(artifact.storageKey);
  });

  test("rejects null bytes found after the bounded text prefix", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    const content = new Uint8Array(9001).fill(0x61);
    content[9000] = 0;
    const initiated = await service.initiate({ ...request, sizeBytes: content.length }, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    storage.objects.set(artifact.storageKey, {
      metadata: {
        sizeBytes: content.length,
        contentType: "text/plain",
        sha256: "a".repeat(64),
      },
      prefix: content.slice(0, 8192),
      content,
    });

    await expect(service.complete(initiated.artifactId, actor)).rejects.toMatchObject({
      code: "binary_text",
    });
  });

  test("keeps archived links live and makes purged links gone", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    artifact.status = "ready";
    await service.setArchived(artifact.id, true, actor);
    expect((await service.publicUrl(artifact.publicId)).status).toBe("redirect");
    await service.purge(artifact.id, { type: "owner", id: "owner", name: "Owner" });
    expect(await service.publicUrl(artifact.publicId)).toEqual({ status: "gone" });
  });

  test("requires archive before purge and restores state when storage deletion fails", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    artifact.status = "ready";

    await expect(
      service.purge(artifact.id, { type: "owner", id: "owner", name: "Owner" }),
    ).rejects.toMatchObject({ code: "invalid_artifact_state" });

    await service.setArchived(artifact.id, true, actor);
    storage.deleteError = new Error("storage unavailable");
    await expect(
      service.purge(artifact.id, { type: "owner", id: "owner", name: "Owner" }),
    ).rejects.toThrow("storage unavailable");
    expect(artifact.status).toBe("ready");
    expect((await service.publicUrl(artifact.publicId)).status).toBe("redirect");
  });

  test("resumes an existing purging tombstone without rolling it back", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    artifact.status = "purging";
    artifact.archivedAt = new Date();

    await service.purge(artifact.id, { type: "owner", id: "owner", name: "Owner" });

    expect(repo.artifacts[0]?.status).toBe("purged");
    expect(repo.events.filter((event) => event.eventType === "purge_started")).toHaveLength(0);
    expect(repo.events.filter((event) => event.eventType === "purged")).toHaveLength(1);
  });

  test("cleanup reconciles stuck purges idempotently", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    artifact.status = "purging";
    artifact.archivedAt = new Date();
    storage.objects.set(artifact.storageKey, {
      metadata: { sizeBytes: 5, contentType: "text/plain", sha256: "a".repeat(64) },
      prefix: new TextEncoder().encode("hello"),
    });

    expect(await service.cleanup()).toBe(1);
    expect(repo.artifacts[0]?.status).toBe("purged");
    expect(storage.deleted).toContain(artifact.storageKey);
    expect(await service.cleanup()).toBe(0);
  });

  test("serves bounded authenticated text previews", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    await service.initiate(request, actor);
    const artifact = repo.artifacts[0];
    if (!artifact) throw new Error("expected artifact");
    artifact.status = "ready";
    storage.objects.set(artifact.storageKey, {
      metadata: { sizeBytes: 5, contentType: "text/plain", sha256: "a".repeat(64) },
      prefix: new TextEncoder().encode("hello"),
    });

    const preview = await service.textPreview(artifact.id);
    expect(new TextDecoder().decode(preview.content)).toBe("hello");
    expect(preview.mimeType).toBe("text/plain");
  });

  test("filters Inbox independently of grouped artifacts", async () => {
    const repo = new MemoryRepository();
    const storage = new MemoryStorage();
    const service = new FileStoreService(repo, storage, testConfig);
    await service.initiate(request, actor);
    await service.initiate({ ...request, group: { kind: "task", title: "Grouped" } }, actor);
    const items = await service.list({
      includeArchived: false,
      inbox: true,
      limit: 100,
      offset: 0,
    });
    expect(items).toHaveLength(1);
    expect(items[0]?.group).toBeNull();
  });
});
