import type { ArtifactKind } from "./contracts.ts";

export interface EvidenceFilePolicy {
  kind: ArtifactKind;
  preferredMimeType: string;
  allowedMimeTypes: readonly string[];
  detectedMimeTypes?: readonly string[];
}

export const evidenceFilePolicies: Readonly<Record<string, EvidenceFilePolicy>> = {
  ".png": {
    kind: "image",
    preferredMimeType: "image/png",
    allowedMimeTypes: ["image/png"],
    detectedMimeTypes: ["image/png"],
  },
  ".jpg": {
    kind: "image",
    preferredMimeType: "image/jpeg",
    allowedMimeTypes: ["image/jpeg"],
    detectedMimeTypes: ["image/jpeg"],
  },
  ".jpeg": {
    kind: "image",
    preferredMimeType: "image/jpeg",
    allowedMimeTypes: ["image/jpeg"],
    detectedMimeTypes: ["image/jpeg"],
  },
  ".webp": {
    kind: "image",
    preferredMimeType: "image/webp",
    allowedMimeTypes: ["image/webp"],
    detectedMimeTypes: ["image/webp"],
  },
  ".gif": {
    kind: "image",
    preferredMimeType: "image/gif",
    allowedMimeTypes: ["image/gif"],
    detectedMimeTypes: ["image/gif"],
  },
  ".mp4": {
    kind: "video",
    preferredMimeType: "video/mp4",
    allowedMimeTypes: ["video/mp4"],
    detectedMimeTypes: ["video/mp4"],
  },
  ".webm": {
    kind: "video",
    preferredMimeType: "video/webm",
    allowedMimeTypes: ["video/webm"],
    detectedMimeTypes: ["video/webm"],
  },
  ".mov": {
    kind: "video",
    preferredMimeType: "video/quicktime",
    allowedMimeTypes: ["video/quicktime"],
    detectedMimeTypes: ["video/quicktime"],
  },
  ".pdf": {
    kind: "pdf",
    preferredMimeType: "application/pdf",
    allowedMimeTypes: ["application/pdf"],
    detectedMimeTypes: ["application/pdf"],
  },
  ".txt": { kind: "text", preferredMimeType: "text/plain", allowedMimeTypes: ["text/plain"] },
  ".md": {
    kind: "text",
    preferredMimeType: "text/markdown",
    allowedMimeTypes: ["text/markdown", "text/plain"],
  },
  ".json": {
    kind: "text",
    preferredMimeType: "application/json",
    allowedMimeTypes: ["application/json", "text/json"],
  },
  ".csv": {
    kind: "text",
    preferredMimeType: "text/csv",
    allowedMimeTypes: ["text/csv", "text/plain"],
  },
  ".log": { kind: "text", preferredMimeType: "text/plain", allowedMimeTypes: ["text/plain"] },
};

export function evidenceFilePolicy(extension: string): EvidenceFilePolicy | undefined {
  return evidenceFilePolicies[extension.toLowerCase()];
}
