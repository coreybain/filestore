import type {
  ArtifactKind,
  ArtifactSummary,
  GroupInput,
  GroupSummary,
} from "../shared/contracts.ts";

export type Actor =
  | { type: "owner"; id: "owner"; name: "Owner" }
  | { type: "agent"; id: string; name: string }
  | { type: "system"; id: "system"; name: "System" };

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyHash: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface SessionRecord {
  id: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface GroupRecord {
  id: string;
  kind: "pull_request" | "task";
  title: string;
  externalUrl: string | null;
  repositoryOwner: string | null;
  repositoryName: string | null;
  pullRequestNumber: number | null;
  createdAt: Date;
  updatedAt: Date;
  artifactCount: number;
}

export interface ArtifactRecord {
  id: string;
  publicId: string;
  storageKey: string;
  originalFilename: string;
  displayName: string;
  description: string | null;
  mimeType: string;
  kind: ArtifactKind;
  sizeBytes: number;
  sha256: string;
  status: "pending" | "ready" | "purging" | "purged" | "rejected";
  rejectionReason: string | null;
  groupId: string | null;
  group: GroupRecord | null;
  uploadedByKeyId: string | null;
  uploadedByKeyName: string;
  gitBranch: string | null;
  gitCommitSha: string | null;
  uploadExpiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  archivedAt: Date | null;
  purgedAt: Date | null;
}

export interface NewArtifact {
  id: string;
  publicId: string;
  storageKey: string;
  originalFilename: string;
  displayName: string;
  description: string | null;
  mimeType: string;
  kind: ArtifactKind;
  sizeBytes: number;
  sha256: string;
  groupId: string | null;
  uploadedByKeyId: string | null;
  uploadedByKeyName: string;
  gitBranch: string | null;
  gitCommitSha: string | null;
  uploadExpiresAt: Date;
}

export interface ArtifactListFilter {
  includeArchived: boolean;
  inbox?: boolean;
  groupId?: string;
  search?: string;
  limit: number;
  offset: number;
}

export interface ArtifactUpdate {
  displayName?: string;
  description?: string | null;
  groupId?: string | null;
}

export function groupSummary(group: GroupRecord): GroupSummary {
  return {
    id: group.id,
    kind: group.kind,
    title: group.title,
    externalUrl: group.externalUrl,
    repositoryOwner: group.repositoryOwner,
    repositoryName: group.repositoryName,
    pullRequestNumber: group.pullRequestNumber,
    artifactCount: group.artifactCount,
    createdAt: group.createdAt.toISOString(),
    updatedAt: group.updatedAt.toISOString(),
  };
}

export function artifactSummary(artifact: ArtifactRecord, publicBaseUrl: string): ArtifactSummary {
  const safeFilename = encodeURIComponent(artifact.originalFilename);
  return {
    id: artifact.id,
    publicId: artifact.publicId,
    publicUrl: `${publicBaseUrl.replace(/\/$/, "")}/f/${artifact.publicId}/${safeFilename}`,
    originalFilename: artifact.originalFilename,
    displayName: artifact.displayName,
    description: artifact.description,
    mimeType: artifact.mimeType,
    kind: artifact.kind,
    sizeBytes: artifact.sizeBytes,
    sha256: artifact.sha256,
    status: artifact.status,
    group: artifact.group ? groupSummary(artifact.group) : null,
    uploadedByKeyName: artifact.uploadedByKeyName,
    gitBranch: artifact.gitBranch,
    gitCommitSha: artifact.gitCommitSha,
    createdAt: artifact.createdAt.toISOString(),
    completedAt: artifact.completedAt?.toISOString() ?? null,
    archivedAt: artifact.archivedAt?.toISOString() ?? null,
    purgedAt: artifact.purgedAt?.toISOString() ?? null,
  };
}

export function normalizeGroupInput(
  input: GroupInput,
): Omit<GroupRecord, "id" | "createdAt" | "updatedAt" | "artifactCount"> {
  if (input.kind === "pull_request") {
    return {
      kind: input.kind,
      title: input.title,
      externalUrl: input.externalUrl,
      repositoryOwner: input.repositoryOwner,
      repositoryName: input.repositoryName,
      pullRequestNumber: input.pullRequestNumber,
    };
  }
  return {
    kind: input.kind,
    title: input.title,
    externalUrl: input.externalUrl ?? null,
    repositoryOwner: null,
    repositoryName: null,
    pullRequestNumber: null,
  };
}
