import { createHash, randomBytes } from "node:crypto";

export const sessionCookieName = "filestore_session";

export function hashSecret(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function createApiKeySecret(): string {
  return `fs_${randomToken(32)}`;
}
