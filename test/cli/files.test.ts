import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256File, validateUploadFile } from "../../src/cli/files.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true })));
});

async function fixture(name: string, contents: string | Uint8Array): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "filestore-file-"));
  temporaryDirectories.push(root);
  const path = join(root, name);
  await writeFile(path, contents);
  return path;
}

describe("upload file validation", () => {
  test("validates UTF-8 text and computes a streaming SHA-256", async () => {
    const path = await fixture("evidence.md", "FileStore evidence\n");
    const validated = await validateUploadFile(path);

    expect(validated).toMatchObject({
      mimeType: "text/markdown",
      kind: "text",
      sizeBytes: 19,
    });
    expect(validated.sha256).toBe(await sha256File(path));
    expect(validated.sha256).toHaveLength(64);
  });

  test("rejects unsupported extensions", async () => {
    const path = await fixture("unsafe.html", "<script>alert(1)</script>");
    await expect(validateUploadFile(path)).rejects.toThrow("Unsupported file type .html");
  });

  test("rejects extension and binary signature mismatches", async () => {
    const path = await fixture("fake.png", "this is not a png");
    await expect(validateUploadFile(path)).rejects.toThrow("do not match the .png extension");
  });

  test("rejects binary data disguised as text", async () => {
    const path = await fixture("fake.txt", Uint8Array.from([0xff, 0xfe, 0xfd]));
    await expect(validateUploadFile(path)).rejects.toThrow("Expected UTF-8 text");
  });
});
