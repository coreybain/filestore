import path from "node:path";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import type { ArtifactKind, GroupInput, UploadInitiateRequest } from "../shared/contracts.ts";
import { evidenceFilePolicy } from "../shared/file-policy.ts";
import { AppError } from "./errors.ts";

const sha256Pattern = /^[a-f0-9]{64}$/i;
const groupSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pull_request"),
    title: z.string().trim().min(1).max(200),
    externalUrl: z.string().url().max(2048),
    repositoryOwner: z.string().trim().min(1).max(200),
    repositoryName: z.string().trim().min(1).max(200),
    pullRequestNumber: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("task"),
    title: z.string().trim().min(1).max(200),
    externalUrl: z.string().url().max(2048).nullable().optional(),
  }),
]);

export const initiateSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  displayName: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(5000).optional(),
  mimeType: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().positive(),
  sha256: z
    .string()
    .regex(sha256Pattern)
    .transform((value) => value.toLowerCase()),
  group: groupSchema.nullable().optional(),
  git: z
    .object({
      branch: z.string().trim().max(500).nullable().optional(),
      commitSha: z
        .string()
        .regex(/^[a-f0-9]{7,64}$/i)
        .nullable()
        .optional(),
    })
    .optional(),
});

export interface ValidatedUpload extends UploadInitiateRequest {
  filename: string;
  kind: ArtifactKind;
  group?: GroupInput | null;
}

export function safeFilename(value: string): string {
  const filename = [...path.basename(value)]
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join("")
    .trim();
  if (!filename || filename === "." || filename === "..") {
    throw new AppError(400, "invalid_filename", "Filename is invalid");
  }
  return filename;
}

export function validateUploadRequest(input: unknown, maxBytes: number): ValidatedUpload {
  const result = initiateSchema.safeParse(input);
  if (!result.success)
    throw new AppError(400, "invalid_request", "Upload request is invalid", result.error.flatten());
  const data = result.data;
  if (data.sizeBytes > maxBytes)
    throw new AppError(413, "file_too_large", `Files must not exceed ${maxBytes} bytes`);
  const filename = safeFilename(data.filename);
  const rule = evidenceFilePolicy(path.extname(filename));
  if (!rule?.allowedMimeTypes.includes(data.mimeType.toLowerCase())) {
    throw new AppError(
      415,
      "unsupported_file_type",
      "The filename extension and MIME type are not allowed",
    );
  }
  return { ...data, filename, mimeType: data.mimeType.toLowerCase(), kind: rule.kind };
}

export async function validateStoredPrefix(
  filename: string,
  declaredMime: string,
  prefix: Uint8Array,
): Promise<void> {
  const extension = path.extname(filename).toLowerCase();
  const rule = evidenceFilePolicy(extension);
  if (!rule?.allowedMimeTypes.includes(declaredMime)) {
    throw new AppError(415, "unsupported_file_type", "The stored file type is not allowed");
  }
  const detected = await fileTypeFromBuffer(prefix);
  if (rule.detectedMimeTypes) {
    if (!detected || !rule.detectedMimeTypes.includes(detected.mime)) {
      throw new AppError(
        422,
        "file_signature_mismatch",
        "Stored bytes do not match the declared file type",
      );
    }
    return;
  }
  if (detected)
    throw new AppError(
      422,
      "file_signature_mismatch",
      "A text file contained a binary file signature",
    );
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(prefix, { stream: true });
    if (text.includes("\0")) {
      throw new AppError(422, "binary_text", "Text artifacts must not contain null bytes");
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(422, "invalid_text_encoding", "Text artifacts must be valid UTF-8");
  }
}

export async function validateTextChunks(chunks: AsyncIterable<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const chunk of chunks) {
    let text: string;
    try {
      text = decoder.decode(chunk, { stream: true });
    } catch {
      throw new AppError(422, "invalid_text_encoding", "Text artifacts must be valid UTF-8");
    }
    if (text.includes("\0")) {
      throw new AppError(422, "binary_text", "Text artifacts must not contain null bytes");
    }
  }
  let finalText: string;
  try {
    finalText = decoder.decode();
  } catch {
    throw new AppError(422, "invalid_text_encoding", "Text artifacts must be valid UTF-8");
  }
  if (finalText.includes("\0")) {
    throw new AppError(422, "binary_text", "Text artifacts must not contain null bytes");
  }
}

export const groupInputSchema = groupSchema;
