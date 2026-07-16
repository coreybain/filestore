import { describe, expect, test } from "bun:test";
import { loadConfig } from "../../src/server/config.ts";
import { AppError } from "../../src/server/errors.ts";
import { validateStoredPrefix, validateUploadRequest } from "../../src/server/validation.ts";

const base = {
  filename: "evidence.mov",
  mimeType: "video/quicktime",
  sizeBytes: 10,
  sha256: "a".repeat(64),
};

describe("upload validation", () => {
  test("allows QuickTime MOV and classifies it as video", () => {
    expect(validateUploadRequest(base, 500).kind).toBe("video");
  });

  test("rejects active content and oversized files", () => {
    expect(() =>
      validateUploadRequest({ ...base, filename: "page.html", mimeType: "text/html" }, 500),
    ).toThrow(AppError);
    expect(() => validateUploadRequest({ ...base, sizeBytes: 501 }, 500)).toThrow(
      "must not exceed",
    );
  });

  test("does not parse an incomplete bounded JSON prefix", async () => {
    const incompleteLargeJsonPrefix = new TextEncoder().encode(
      `{"evidence":"${"x".repeat(9000)}`.slice(0, 8192),
    );
    await expect(
      validateStoredPrefix("evidence.json", "application/json", incompleteLargeJsonPrefix),
    ).resolves.toBeUndefined();
  });

  test("rejects a binary signature disguised as text", async () => {
    const png = Uint8Array.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...new Array(40).fill(0),
    ]);
    await expect(validateStoredPrefix("evidence.txt", "text/plain", png)).rejects.toBeInstanceOf(
      AppError,
    );
  });
});

test("normalizes Railway bucket URL style names", () => {
  const baseEnv = {
    DATABASE_URL: "postgres://test",
    FILESTORE_ADMIN_PASSWORD_HASH: "hash",
    AWS_ENDPOINT_URL: "https://storage.railway.app",
    AWS_ACCESS_KEY_ID: "key",
    AWS_SECRET_ACCESS_KEY: "secret",
    AWS_S3_BUCKET_NAME: "bucket",
  };
  expect(loadConfig({ ...baseEnv, AWS_S3_URL_STYLE: "virtual-host" }).AWS_S3_URL_STYLE).toBe(
    "virtual",
  );
  expect(loadConfig({ ...baseEnv, AWS_S3_URL_STYLE: "path-style" }).AWS_S3_URL_STYLE).toBe("path");
});
