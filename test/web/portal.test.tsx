import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ArtifactSummary } from "../../src/shared/contracts";
import { ArtifactRow } from "../../src/web/src/ArtifactRow";
import { formatBytes, initials } from "../../src/web/src/utils";
import "./setup";

const artifact: ArtifactSummary = {
  id: "artifact-1",
  publicId: "public-1",
  publicUrl: "https://files.example/f/public-1/screenshot.png",
  originalFilename: "screenshot.png",
  displayName: "Responsive ticket layout",
  description: "Ticket layout at mobile width",
  mimeType: "image/png",
  kind: "image",
  sizeBytes: 1_572_864,
  sha256: "a".repeat(64),
  status: "ready",
  group: null,
  uploadedByKeyName: "Codex",
  gitBranch: "feature/tickets",
  gitCommitSha: "abc123",
  createdAt: "2026-07-16T00:00:00.000Z",
  completedAt: "2026-07-16T00:00:01.000Z",
  archivedAt: null,
  purgedAt: null,
};

afterEach(cleanup);

describe("ArtifactRow", () => {
  test("presents the artifact as an accessible evidence record", () => {
    const view = render(
      <ArtifactRow artifact={artifact} selected={false} onSelect={() => undefined} />,
    );

    expect(view.getByText("Responsive ticket layout")).toBeTruthy();
    expect(view.getByText("Inbox")).toBeTruthy();
    expect(
      view.getByRole("link", { name: /open responsive ticket layout/i }).getAttribute("href"),
    ).toBe(artifact.publicUrl);
  });

  test("opens the inspector from its primary button", () => {
    const onSelect = mock(() => undefined);
    const view = render(<ArtifactRow artifact={artifact} selected={false} onSelect={onSelect} />);

    fireEvent.click(view.getByRole("button"));

    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe("portal formatting", () => {
  test("formats evidence sizes for quick scanning", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1_572_864)).toBe("1.5 MB");
  });

  test("creates compact owner initials", () => {
    expect(initials("File Store")).toBe("FS");
  });
});
