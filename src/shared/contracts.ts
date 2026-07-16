export const artifactKinds = ["image", "video", "pdf", "text"] as const;
export type ArtifactKind = (typeof artifactKinds)[number];

export const groupKinds = ["pull_request", "task"] as const;
export type GroupKind = (typeof groupKinds)[number];

export interface GroupSummary {
  id: string;
  kind: GroupKind;
  title: string;
  externalUrl: string | null;
  repositoryOwner: string | null;
  repositoryName: string | null;
  pullRequestNumber: number | null;
  artifactCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactSummary {
  id: string;
  publicId: string;
  publicUrl: string;
  originalFilename: string;
  displayName: string;
  description: string | null;
  mimeType: string;
  kind: ArtifactKind;
  sizeBytes: number;
  sha256: string;
  status: "pending" | "ready" | "purging" | "purged" | "rejected";
  group: GroupSummary | null;
  uploadedByKeyName: string;
  gitBranch: string | null;
  gitCommitSha: string | null;
  createdAt: string;
  completedAt: string | null;
  archivedAt: string | null;
  purgedAt: string | null;
}

export interface UploadInitiateRequest {
  filename: string;
  displayName?: string;
  description?: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  group?: GroupInput | null;
  git?: {
    branch?: string | null;
    commitSha?: string | null;
  };
}

export type GroupInput =
  | {
      kind: "pull_request";
      title: string;
      externalUrl: string;
      repositoryOwner: string;
      repositoryName: string;
      pullRequestNumber: number;
    }
  | {
      kind: "task";
      title: string;
      externalUrl?: string | null;
    };

export interface UploadInitiateResponse {
  artifactId: string;
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
  expiresAt: string;
}

export interface UploadCompleteResponse {
  artifact: ArtifactSummary;
  markdown: string;
}

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}
