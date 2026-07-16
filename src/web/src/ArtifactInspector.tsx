import {
  Archive,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import type { ArtifactSummary, GroupSummary } from "../../shared/contracts";
import { ArtifactPreview } from "./ArtifactPreview";
import { api } from "./api";
import { formatBytes, formatDate } from "./utils";

interface InspectorProps {
  artifact: ArtifactSummary;
  groups: GroupSummary[];
  onClose: () => void;
  onChange: (artifact: ArtifactSummary) => void;
  onPurge: (id: string) => void;
}

export function ArtifactInspector({
  artifact,
  groups,
  onClose,
  onChange,
  onPurge,
}: InspectorProps) {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(artifact.displayName);
  const [description, setDescription] = useState(artifact.description ?? "");
  const [groupId, setGroupId] = useState(artifact.group?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);

  useEffect(() => {
    setEditing(false);
    setDisplayName(artifact.displayName);
    setDescription(artifact.description ?? "");
    setGroupId(artifact.group?.id ?? "");
    setConfirmPurge(false);
    setError(null);
  }, [artifact]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateArtifact(artifact.id, {
        displayName,
        description: description.trim() || null,
        groupId: groupId || null,
      });
      onChange(updated);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save changes");
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchive() {
    setError(null);
    try {
      onChange(
        artifact.archivedAt
          ? await api.restoreArtifact(artifact.id)
          : await api.archiveArtifact(artifact.id),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update artifact");
    }
  }

  async function purge() {
    setSaving(true);
    setError(null);
    try {
      await api.purgeArtifact(artifact.id);
      onPurge(artifact.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not permanently purge artifact");
      setSaving(false);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(artifact.publicUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <aside className="inspector" aria-label={`Details for ${artifact.displayName}`}>
      <header className="inspector__header">
        <p className="folio">EVIDENCE / {artifact.publicId.slice(0, 7).toUpperCase()}</p>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close details">
          <X aria-hidden="true" />
        </button>
      </header>

      <ArtifactPreview artifact={artifact} />

      <div className="inspector__body">
        {editing ? (
          <form className="edit-form" onSubmit={save}>
            <label htmlFor="display-name">Display name</label>
            <input
              id="display-name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              required
            />
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What does this evidence show?"
              rows={4}
            />
            <label htmlFor="group">Filed under</label>
            <select id="group" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
              <option value="">Inbox</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.kind === "pull_request" ? "PR · " : "Task · "}
                  {group.title}
                </option>
              ))}
            </select>
            {error ? <p className="form-error">{error}</p> : null}
            <div className="form-actions">
              <button className="button button--primary" type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </button>
              <button
                className="button button--quiet"
                type="button"
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="inspector__title">
              <div>
                <p className="eyebrow">{artifact.kind.toUpperCase()} EVIDENCE</p>
                <h2>{artifact.displayName}</h2>
              </div>
              <button
                className="button button--quiet"
                type="button"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            </div>
            {artifact.description ? (
              <p className="inspector__description">{artifact.description}</p>
            ) : null}
            <dl className="evidence-facts">
              <div>
                <dt>Filed under</dt>
                <dd>
                  {artifact.group?.externalUrl ? (
                    <a href={artifact.group.externalUrl} target="_blank" rel="noreferrer">
                      {artifact.group.title} <ExternalLink aria-hidden="true" />
                    </a>
                  ) : (
                    (artifact.group?.title ?? "Inbox")
                  )}
                </dd>
              </div>
              <div>
                <dt>Submitted</dt>
                <dd>{formatDate(artifact.completedAt ?? artifact.createdAt)}</dd>
              </div>
              <div>
                <dt>Agent</dt>
                <dd>{artifact.uploadedByKeyName}</dd>
              </div>
              <div>
                <dt>File</dt>
                <dd>
                  {formatBytes(artifact.sizeBytes)} · {artifact.mimeType}
                </dd>
              </div>
              {artifact.gitCommitSha ? (
                <div>
                  <dt>Commit</dt>
                  <dd>{artifact.gitCommitSha.slice(0, 12)}</dd>
                </div>
              ) : null}
              <div>
                <dt>SHA-256</dt>
                <dd className="hash">{artifact.sha256}</dd>
              </div>
            </dl>
            {error ? <p className="form-error">{error}</p> : null}
            <div className="inspector__links">
              <button className="button button--secondary" type="button" onClick={copyLink}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? "Copied" : "Copy stable link"}
              </button>
              <a
                className="button button--quiet"
                href={artifact.publicUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open raw <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
            <div className="danger-zone">
              <button className="text-button" type="button" onClick={toggleArchive}>
                {artifact.archivedAt ? (
                  <RotateCcw aria-hidden="true" />
                ) : (
                  <Archive aria-hidden="true" />
                )}
                {artifact.archivedAt ? "Restore to evidence room" : "Move to archive"}
              </button>
              {artifact.archivedAt && !confirmPurge ? (
                <button
                  className="text-button text-button--danger"
                  type="button"
                  onClick={() => setConfirmPurge(true)}
                >
                  <Trash2 aria-hidden="true" /> Permanently purge
                </button>
              ) : artifact.archivedAt ? (
                <div className="purge-confirm" role="alert">
                  <p>This deletes the stored file. Its public link will return 410 Gone.</p>
                  <div>
                    <button
                      className="button button--danger"
                      type="button"
                      onClick={purge}
                      disabled={saving}
                    >
                      {saving ? "Purging…" : "Yes, purge forever"}
                    </button>
                    <button
                      className="button button--quiet"
                      type="button"
                      onClick={() => setConfirmPurge(false)}
                    >
                      Keep file
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
