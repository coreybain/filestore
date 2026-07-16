import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { fileTypeFromFile } from "file-type";
import type { ArtifactKind } from "../shared/contracts.ts";
import { evidenceFilePolicy } from "../shared/file-policy.ts";
import { CliError } from "./errors.ts";

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export interface ValidatedFile {
  path: string;
  sizeBytes: number;
  sha256: string;
  mimeType: string;
  kind: ArtifactKind;
}

export async function validateUploadFile(path: string): Promise<ValidatedFile> {
  let metadata: Awaited<ReturnType<typeof stat>>;
  try {
    metadata = await stat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CliError(`File does not exist: ${path}`);
    }
    throw error;
  }
  if (!metadata.isFile()) throw new CliError(`Upload path is not a file: ${path}`);
  if (metadata.size === 0) throw new CliError("Cannot upload an empty file.");
  if (metadata.size > MAX_UPLOAD_BYTES) {
    throw new CliError(`File exceeds the 500 MB upload limit (${formatBytes(metadata.size)}).`);
  }

  const extension = extname(path).toLowerCase();
  const allowed = evidenceFilePolicy(extension);
  if (!allowed) {
    throw new CliError(
      `Unsupported file type ${extension || "(no extension)"}. Upload an image, video, PDF, or supported text file.`,
    );
  }

  const detected = await fileTypeFromFile(path);
  if (allowed.detectedMimeTypes) {
    const detectedMimes = allowed.detectedMimeTypes;
    if (!detected || !detectedMimes.includes(detected.mime)) {
      throw new CliError(
        `File contents do not match the ${extension} extension${detected ? ` (detected ${detected.mime})` : ""}.`,
      );
    }
  } else {
    if (detected) {
      throw new CliError(`Expected UTF-8 text but detected ${detected.mime}.`);
    }
    await assertUtf8Text(path);
  }

  return {
    path,
    sizeBytes: metadata.size,
    sha256: await sha256File(path),
    mimeType: allowed.preferredMimeType,
    kind: allowed.kind,
  };
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export function fileBody(path: string): Blob {
  return Bun.file(path);
}

async function assertUtf8Text(path: string): Promise<void> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const chunk of createReadStream(path)) {
      const text = decoder.decode(chunk as Buffer, { stream: true });
      if (text.includes("\0")) throw new Error("null byte");
    }
    decoder.decode();
  } catch {
    throw new CliError("Text uploads must contain valid UTF-8 without null bytes.");
  }
}

function formatBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
