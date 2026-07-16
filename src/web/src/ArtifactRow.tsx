import { Archive, ArrowUpRight, FileText, Film, Image as ImageIcon } from "lucide-react";
import type { ArtifactSummary } from "../../shared/contracts";
import { formatBytes, formatDate } from "./utils";

const kindIcons = {
  image: ImageIcon,
  video: Film,
  pdf: FileText,
  text: FileText,
};

export function ArtifactRow({
  artifact,
  selected,
  onSelect,
}: {
  artifact: ArtifactSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const KindIcon = kindIcons[artifact.kind];
  return (
    <article className={`artifact-row ${selected ? "artifact-row--selected" : ""}`}>
      <button
        className="artifact-row__open"
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
      >
        <span className="artifact-row__kind">
          <KindIcon aria-hidden="true" />
          <span className="sr-only">{artifact.kind}</span>
        </span>
        <span className="artifact-row__identity">
          <strong>{artifact.displayName}</strong>
          <span>{artifact.originalFilename}</span>
        </span>
        <span className="artifact-row__context">
          {artifact.group ? artifact.group.title : "Inbox"}
        </span>
        <span className="artifact-row__meta">
          <span>{formatBytes(artifact.sizeBytes)}</span>
          <time dateTime={artifact.createdAt}>{formatDate(artifact.createdAt)}</time>
        </span>
        {artifact.archivedAt ? (
          <Archive className="artifact-row__archive" aria-label="Archived" />
        ) : null}
      </button>
      <a
        className="artifact-row__raw"
        href={artifact.publicUrl}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open ${artifact.displayName} in a new tab`}
      >
        <ArrowUpRight aria-hidden="true" />
      </a>
    </article>
  );
}
