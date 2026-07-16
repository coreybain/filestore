import { FileText, Film } from "lucide-react";
import { useEffect, useState } from "react";
import type { ArtifactSummary } from "../../shared/contracts";

export function ArtifactPreview({
  artifact,
  compact = false,
}: {
  artifact: ArtifactSummary;
  compact?: boolean;
}) {
  if (artifact.kind === "image") {
    return (
      <div className={`preview preview--image ${compact ? "preview--compact" : ""}`}>
        <img src={artifact.publicUrl} alt={`Preview of ${artifact.displayName}`} loading="lazy" />
      </div>
    );
  }
  if (artifact.kind === "video") {
    return compact ? (
      <PreviewPlaceholder icon={<Film />} label="Video evidence" />
    ) : (
      <div className="preview preview--media">
        <video controls preload="metadata">
          <source src={artifact.publicUrl} type={artifact.mimeType} />
          <track kind="captions" />
          Your browser cannot play this recording.
        </video>
      </div>
    );
  }
  if (artifact.kind === "pdf") {
    return compact ? (
      <PreviewPlaceholder icon={<FileText />} label="PDF document" />
    ) : (
      <div className="preview preview--document">
        <object data={artifact.publicUrl} type="application/pdf" title={artifact.displayName}>
          <a href={artifact.publicUrl} target="_blank" rel="noreferrer">
            Open PDF
          </a>
        </object>
      </div>
    );
  }
  return compact ? (
    <PreviewPlaceholder icon={<FileText />} label="Text evidence" />
  ) : (
    <TextPreview artifact={artifact} />
  );
}

function PreviewPlaceholder({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="preview preview--placeholder">
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </div>
  );
}

function TextPreview({ artifact }: { artifact: ArtifactSummary }) {
  const [text, setText] = useState<string>("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setText("");
    setFailed(false);
    fetch(`/api/v1/artifacts/${encodeURIComponent(artifact.id)}/preview`, {
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load text");
        return response.text();
      })
      .then((value) => setText(value.slice(0, 100_000)))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setFailed(true);
      });
    return () => controller.abort();
  }, [artifact.id]);

  return (
    <div className="preview preview--text">
      {failed ? (
        <p>
          Preview unavailable. <a href={artifact.publicUrl}>Open the file instead.</a>
        </p>
      ) : (
        <pre>{text || "Loading text…"}</pre>
      )}
    </div>
  );
}
