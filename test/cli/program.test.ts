import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../../src/cli/program.ts";
import type { CliDependencies, Fetcher } from "../../src/cli/types.ts";
import type { ArtifactSummary } from "../../src/shared/contracts.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true })));
});

describe("CLI program", () => {
  test("whoami sends bearer auth and emits stable JSON", async () => {
    const authorization: { value: string | null } = { value: null };
    const { dependencies, stdout } = dependenciesWithFetch(async (_input, init) => {
      authorization.value = new Headers(init?.headers).get("Authorization");
      return jsonResponse({
        ok: true,
        data: { actor: { type: "agent", id: "key_1", name: "Codex" } },
      });
    });

    await runCli(["whoami", "--json"], dependencies);

    expect(authorization.value).toBe("Bearer fs_test_key");
    expect(JSON.parse(stdout.join(""))).toEqual({
      actor: { type: "agent", id: "key_1", name: "Codex" },
    });
  });

  test("performs initiate, direct PUT, and complete without leaking bearer auth", async () => {
    const root = await mkdtemp(join(tmpdir(), "filestore-upload-"));
    temporaryDirectories.push(root);
    const path = join(root, "result.md");
    await writeFile(path, "Evidence\n");
    const calls: Array<{ url: string; method: string; authorization: string | null }> = [];
    const artifact = sampleArtifact();
    const { dependencies, stdout } = dependenciesWithFetch(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        authorization: new Headers(init?.headers).get("Authorization"),
      });
      if (url.endsWith("/uploads/initiate")) {
        return jsonResponse({
          ok: true,
          data: {
            artifactId: "artifact_1",
            uploadUrl: "https://bucket.example.com/presigned",
            uploadHeaders: { "x-upload-token": "token" },
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        });
      }
      if (url === "https://bucket.example.com/presigned")
        return new Response(null, { status: 200 });
      return jsonResponse({
        ok: true,
        data: { artifact, markdown: "[View Result](https://files.example.com/f/public/result.md)" },
      });
    }, root);

    await runCli(["upload", path, "--no-pr", "--json"], dependencies);

    expect(calls.map(({ method }) => method)).toEqual(["POST", "PUT", "POST"]);
    expect(calls[0]?.authorization).toBe("Bearer fs_test_key");
    expect(calls[1]?.authorization).toBeNull();
    expect(calls[2]?.authorization).toBe("Bearer fs_test_key");
    expect(JSON.parse(stdout.join(""))).toEqual({
      artifactId: "artifact_1",
      url: artifact.publicUrl,
      markdown: "[View Result](https://files.example.com/f/public/result.md)",
      group: null,
      sha256: artifact.sha256,
      kind: "text",
      mimeType: "text/markdown",
      sizeBytes: 9,
    });
  });

  test("lists every artifact page while preserving filters", async () => {
    const artifacts = Array.from({ length: 205 }, (_, index) =>
      sampleArtifact(`artifact_${index}`),
    );
    const requestedUrls: URL[] = [];
    const { dependencies, stdout } = dependenciesWithFetch(async (input) => {
      const url = new URL(String(input));
      requestedUrls.push(url);
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      return jsonResponse({ ok: true, data: { items: artifacts.slice(offset, offset + limit) } });
    });

    await runCli(
      [
        "artifacts",
        "list",
        "--group-id",
        "group_1",
        "--archived",
        "--search",
        "evidence",
        "--json",
      ],
      dependencies,
    );

    const output = JSON.parse(stdout.join("")) as {
      items: Array<{ artifactId: string; markdown: string; url: string }>;
    };
    expect(output.items).toHaveLength(205);
    expect(output.items.at(-1)?.artifactId).toBe("artifact_204");
    expect(output.items[0]?.url).toBe(artifacts[0]?.publicUrl);
    expect(output.items[0]?.markdown).toBe(
      `[View ${artifacts[0]?.displayName}](${artifacts[0]?.publicUrl})`,
    );
    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls.map((url) => url.searchParams.get("offset"))).toEqual(["0", "200"]);
    for (const url of requestedUrls) {
      expect(url.searchParams.get("limit")).toBe("200");
      expect(url.searchParams.get("groupId")).toBe("group_1");
      expect(url.searchParams.get("archived")).toBe("include");
      expect(url.searchParams.get("search")).toBe("evidence");
    }
  });

  test("uses the stable artifact JSON shape for artifact commands", async () => {
    const artifact = sampleArtifact();
    const { dependencies, stdout } = dependenciesWithFetch(async () =>
      jsonResponse({ ok: true, data: artifact }),
    );

    await runCli(["artifacts", "show", artifact.id, "--json"], dependencies);

    expect(JSON.parse(stdout.join(""))).toEqual({
      artifactId: artifact.id,
      url: artifact.publicUrl,
      markdown: `[View ${artifact.displayName}](${artifact.publicUrl})`,
      group: artifact.group,
      mimeType: artifact.mimeType,
      sizeBytes: artifact.sizeBytes,
      sha256: artifact.sha256,
      kind: artifact.kind,
      status: artifact.status,
      archivedAt: artifact.archivedAt,
    });
  });
});

function dependenciesWithFetch(
  fetchImplementation: Fetcher,
  cwd = "/repo",
): { dependencies: CliDependencies; stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    dependencies: {
      fetch: fetchImplementation,
      runCommand: async () => ({ stdout: "", stderr: "", exitCode: 1 }),
      stdout: { write: (message) => stdout.push(message) },
      stderr: { write: (message) => stderr.push(message) },
      cwd,
      env: {
        FILESTORE_API_URL: "https://files.example.com",
        FILESTORE_API_KEY: "fs_test_key",
      },
      homeDir: cwd,
    },
  };
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sampleArtifact(id = "artifact_1"): ArtifactSummary {
  return {
    id,
    publicId: `public_${id}`,
    publicUrl: `https://files.example.com/f/public_${id}/result.md`,
    originalFilename: "result.md",
    displayName: "Result",
    description: null,
    mimeType: "text/markdown",
    kind: "text",
    sizeBytes: 9,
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
