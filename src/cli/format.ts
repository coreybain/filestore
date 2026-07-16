import type { ArtifactSummary, GroupSummary } from "../shared/contracts.ts";

export function artifactMarkdown(artifact: ArtifactSummary): string {
  const label = escapeMarkdown(artifact.displayName || artifact.originalFilename);
  if (artifact.kind === "image") return `![${label}](${artifact.publicUrl})`;
  if (artifact.kind === "video") return `[Watch ${label}](${artifact.publicUrl})`;
  if (artifact.kind === "pdf") return `[View ${label}](${artifact.publicUrl})`;
  return `[View ${label}](${artifact.publicUrl})`;
}

export function formatArtifact(artifact: ArtifactSummary): string {
  const lines = [
    `${artifact.displayName} (${artifact.id})`,
    artifact.publicUrl,
    `${artifact.kind} · ${formatBytes(artifact.sizeBytes)} · ${artifact.mimeType}`,
    `Group: ${artifact.group?.title ?? "Inbox"}`,
    `SHA-256: ${artifact.sha256}`,
  ];
  if (artifact.description) lines.push(artifact.description);
  if (artifact.archivedAt) lines.push(`Archived: ${artifact.archivedAt}`);
  return lines.join("\n");
}

export function formatGroup(group: GroupSummary): string {
  const suffix = group.externalUrl ? ` · ${group.externalUrl}` : "";
  return `${group.title} (${group.id}) · ${group.kind} · ${group.artifactCount} artifacts${suffix}`;
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\[\]]/g, "\\$&");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
