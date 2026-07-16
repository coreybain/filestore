import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  getStateDir,
  normalizeApiUrl,
  readStoredConfig,
  resolveConfig,
  writeStoredConfig,
} from "../../src/cli/config.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true })));
});

describe("CLI config", () => {
  test("writes credentials with private directory and file permissions", async () => {
    const root = await mkdtemp(join(tmpdir(), "filestore-config-"));
    temporaryDirectories.push(root);
    const context = { env: {}, homeDir: root };

    await writeStoredConfig(context, {
      apiUrl: "https://files.example.com/",
      apiKey: "agent_secret",
    });

    const stateDir = getStateDir(context);
    expect((await stat(stateDir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(stateDir, "config.json"))).mode & 0o777).toBe(0o600);
    expect(await readStoredConfig(context)).toEqual({
      apiUrl: "https://files.example.com",
      apiKey: "agent_secret",
    });
    expect(await readFile(join(stateDir, "config.json"), "utf8")).not.toContain("undefined");
  });

  test("environment values override stored credentials", async () => {
    const root = await mkdtemp(join(tmpdir(), "filestore-config-"));
    temporaryDirectories.push(root);
    await writeStoredConfig(
      { env: {}, homeDir: root },
      {
        apiUrl: "https://stored.example.com",
        apiKey: "stored",
      },
    );

    await expect(
      resolveConfig({
        env: { FILESTORE_API_URL: "https://env.example.com", FILESTORE_API_KEY: "env" },
        homeDir: root,
      }),
    ).resolves.toEqual({ apiUrl: "https://env.example.com", apiKey: "env" });
  });

  test("allows HTTP only for local development", () => {
    expect(normalizeApiUrl("http://localhost:8080/")).toBe("http://localhost:8080");
    expect(() => normalizeApiUrl("http://files.example.com")).toThrow("must use HTTPS");
    expect(() => normalizeApiUrl("https://agent:secret@files.example.com")).toThrow(
      "must not contain embedded credentials",
    );
  });
});
