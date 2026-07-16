import { afterEach, describe, expect, mock, test } from "bun:test";
import type { ArtifactSummary } from "../../src/shared/contracts";
import { api } from "../../src/web/src/api";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("portal API", () => {
  test("fetches every artifact page and preserves filters", async () => {
    const artifacts = Array.from({ length: 205 }, (_, index) => artifact(`artifact_${index}`));
    const requestedUrls: URL[] = [];
    globalThis.fetch = mock(async (input: string | URL | Request) => {
      const url = new URL(String(input), "http://localhost");
      requestedUrls.push(url);
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      return response({ items: artifacts.slice(offset, offset + limit) });
    }) as unknown as typeof globalThis.fetch;

    const result = await api.artifacts({
      query: "evidence",
      groupId: "group_1",
      archived: true,
    });

    expect(result).toHaveLength(205);
    expect(result.at(-1)?.id).toBe("artifact_204");
    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls.map((url) => url.searchParams.get("offset"))).toEqual(["0", "200"]);
    for (const url of requestedUrls) {
      expect(url.searchParams.get("limit")).toBe("200");
      expect(url.searchParams.get("search")).toBe("evidence");
      expect(url.searchParams.get("groupId")).toBe("group_1");
      expect(url.searchParams.get("archived")).toBe("include");
    }
  });
});

function response(data: unknown): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function artifact(id: string): ArtifactSummary {
  return {
    id,
    publicId: `public_${id}`,
    publicUrl: `https://files.example.com/f/public_${id}/result.png`,
    originalFilename: "result.png",
    displayName: id,
    description: null,
    mimeType: "image/png",
    kind: "image",
    sizeBytes: 1024,
    sha256: "a".repeat(64),
    status: "ready",
    group: null,
    uploadedByKeyName: "Codex",
    gitBranch: null,
    gitCommitSha: null,
    createdAt: "2026-07-16T00:00:00.000Z",
    completedAt: "2026-07-16T00:00:01.000Z",
    archivedAt: null,
    purgedAt: null,
  };
}
