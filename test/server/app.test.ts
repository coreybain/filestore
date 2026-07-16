import { afterEach, describe, expect, test } from "bun:test";
import type { Server } from "node:http";
import { createApp } from "../../src/server/app.ts";
import type { Config } from "../../src/server/config.ts";
import { hashSecret } from "../../src/server/security.ts";
import { FileStoreService } from "../../src/server/service.ts";
import { MemoryRepository, MemoryStorage, testConfig } from "./fakes.ts";

let server: Server | undefined;

afterEach(() => server?.close());

async function start(repo: MemoryRepository, config: Config = testConfig) {
  const storage = new MemoryStorage();
  const service = new FileStoreService(repo, storage, config);
  const app = createApp({
    config,
    repo,
    service,
    verifyPassword: async (password) => password === "correct",
  });
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test server address");
  return `http://127.0.0.1:${address.port}`;
}

describe("HTTP authorization", () => {
  test("authenticates a named agent key and denies owner-only operations", async () => {
    const repo = new MemoryRepository();
    repo.keys.push({
      id: "key-1",
      name: "Codex",
      keyHash: hashSecret("fs_secret"),
      createdAt: new Date(),
      lastUsedAt: null,
      revokedAt: null,
    });
    const baseUrl = await start(repo);
    const headers = { authorization: "Bearer fs_secret" };
    const whoami = await fetch(`${baseUrl}/api/v1/whoami`, { headers });
    expect(whoami.status).toBe(200);
    expect(await whoami.json()).toMatchObject({
      ok: true,
      data: { actor: { type: "agent", name: "Codex" } },
    });
    const keys = await fetch(`${baseUrl}/api/v1/keys`, { headers });
    expect(keys.status).toBe(403);
  });

  test("creates an owner session and reveals a new key once", async () => {
    const repo = new MemoryRepository();
    const baseUrl = await start(repo);
    const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "correct" }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toStartWith("filestore_session=");
    const created = await fetch(`${baseUrl}/api/v1/keys`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: cookie ?? "",
        origin: "https://files.test",
      },
      body: JSON.stringify({ name: "Claude" }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { data: { key: string; apiKey: { name: string } } };
    expect(body.data.key).toStartWith("fs_");
    expect(body.data.apiKey.name).toBe("Claude");
    expect(repo.keys[0]?.keyHash).not.toBe(body.data.key);
  });

  test("requires the exact configured Origin for every owner mutation", async () => {
    const repo = new MemoryRepository();
    const baseUrl = await start(repo);
    const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "correct" }),
    });
    const cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    const group = { kind: "task", title: "Origin protected" };

    for (const origin of [undefined, "https://attacker.test"]) {
      const response = await fetch(`${baseUrl}/api/v1/groups`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          ...(origin ? { origin } : {}),
        },
        body: JSON.stringify(group),
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: "invalid_origin" },
      });
    }

    const allowed = await fetch(`${baseUrl}/api/v1/groups`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie,
        origin: "https://files.test",
      },
      body: JSON.stringify(group),
    });
    expect(allowed.status).toBe(201);
  });

  test("allows bearer agent mutations without an Origin header", async () => {
    const repo = new MemoryRepository();
    repo.keys.push({
      id: "key-1",
      name: "Codex",
      keyHash: hashSecret("fs_secret"),
      createdAt: new Date(),
      lastUsedAt: null,
      revokedAt: null,
    });
    const baseUrl = await start(repo);
    const response = await fetch(`${baseUrl}/api/v1/groups`, {
      method: "POST",
      headers: {
        authorization: "Bearer fs_secret",
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: "task", title: "Agent mutation" }),
    });
    expect(response.status).toBe(201);
  });

  test("includes the virtual-hosted bucket origin in preview CSP sources", async () => {
    const repo = new MemoryRepository();
    const baseUrl = await start(repo, { ...testConfig, AWS_S3_URL_STYLE: "virtual" });
    const response = await fetch(`${baseUrl}/healthz`);
    const policy = response.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("img-src 'self' https://test.s3.test");
    expect(policy).toContain("media-src 'self' https://test.s3.test");
    expect(policy).toContain("object-src 'self' https://test.s3.test");
  });
});
