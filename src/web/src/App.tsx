import {
  Archive,
  FileCheck2,
  FolderKanban,
  GitPullRequest,
  Inbox,
  KeyRound,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ArtifactKind, ArtifactSummary, GroupSummary } from "../../shared/contracts";
import { ArtifactInspector } from "./ArtifactInspector";
import { ArtifactRow } from "./ArtifactRow";
import { api } from "./api";
import { KeyManager } from "./KeyManager";
import { Login } from "./Login";

type View =
  | { type: "inbox" }
  | { type: "group"; groupId: string }
  | { type: "archive" }
  | { type: "keys" };

const kindLabels: Record<ArtifactKind | "all", string> = {
  all: "All formats",
  image: "Images",
  video: "Video",
  pdf: "PDFs",
  text: "Text",
};

export function App() {
  const [authState, setAuthState] = useState<"checking" | "signed-out" | "signed-in">("checking");
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [view, setView] = useState<View>({ type: "inbox" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<ArtifactKind | "all">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const checkSession = useCallback(async () => {
    try {
      await api.session();
      setAuthState("signed-in");
    } catch {
      setAuthState("signed-out");
    }
  }, []);

  const loadEvidence = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextArtifacts, nextGroups] = await Promise.all([
        api.artifacts({ archived: true }),
        api.groups(),
      ]);
      setArtifacts(nextArtifacts);
      setGroups(nextGroups);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the evidence room");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (authState === "signed-in") void loadEvidence();
  }, [authState, loadEvidence]);

  const selected = artifacts.find((artifact) => artifact.id === selectedId) ?? null;
  const currentGroup =
    view.type === "group" ? groups.find((group) => group.id === view.groupId) : null;

  const visibleArtifacts = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return artifacts
      .filter((artifact) => artifact.status === "ready")
      .filter((artifact) => {
        if (view.type === "archive") return Boolean(artifact.archivedAt);
        if (artifact.archivedAt) return false;
        if (view.type === "inbox") return !artifact.group;
        if (view.type === "group") return artifact.group?.id === view.groupId;
        return false;
      })
      .filter((artifact) => kind === "all" || artifact.kind === kind)
      .filter((artifact) => {
        if (!normalizedQuery) return true;
        return [
          artifact.displayName,
          artifact.originalFilename,
          artifact.description,
          artifact.group?.title,
          artifact.uploadedByKeyName,
        ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery));
      });
  }, [artifacts, kind, query, view]);

  function navigate(nextView: View) {
    setView(nextView);
    setSelectedId(null);
    setMenuOpen(false);
  }

  function replaceArtifact(updated: ArtifactSummary) {
    setArtifacts((current) =>
      current.map((artifact) => (artifact.id === updated.id ? updated : artifact)),
    );
  }

  async function logout() {
    try {
      await api.logout();
    } finally {
      setAuthState("signed-out");
      setArtifacts([]);
      setGroups([]);
    }
  }

  if (authState === "checking") return <AppLoading />;
  if (authState === "signed-out") return <Login onSuccess={() => setAuthState("signed-in")} />;

  const title =
    view.type === "archive"
      ? "Archive"
      : view.type === "inbox"
        ? "Inbox"
        : (currentGroup?.title ?? "Evidence");
  const subtitle =
    view.type === "archive"
      ? "Preserved links, cleared from active review."
      : view.type === "inbox"
        ? "New evidence waiting to be filed."
        : currentGroup?.kind === "pull_request"
          ? `${currentGroup.repositoryOwner}/${currentGroup.repositoryName} · Pull request #${currentGroup.pullRequestNumber}`
          : "Project and task evidence.";

  return (
    <div className={`app-shell ${selected ? "app-shell--inspecting" : ""}`}>
      <button
        className="mobile-menu-button"
        type="button"
        onClick={() => setMenuOpen(true)}
        aria-label="Open navigation"
      >
        <Menu aria-hidden="true" />
      </button>
      <Sidebar
        groups={groups}
        artifacts={artifacts}
        view={view}
        open={menuOpen}
        onNavigate={navigate}
        onClose={() => setMenuOpen(false)}
        onLogout={() => void logout()}
      />

      <main className="evidence-main" id="main-content">
        {view.type === "keys" ? (
          <KeyManager />
        ) : (
          <>
            <header className="page-heading evidence-heading">
              <div>
                <p className="folio">
                  {view.type === "group" && currentGroup?.kind === "pull_request"
                    ? `PULL REQUEST / ${currentGroup.pullRequestNumber}`
                    : "EVIDENCE REGISTER"}
                </p>
                <h1>{title}</h1>
                <p>{subtitle}</p>
              </div>
              <button
                className="icon-button refresh-button"
                type="button"
                onClick={() => void loadEvidence()}
                aria-label="Refresh evidence"
              >
                <RefreshCw aria-hidden="true" />
              </button>
            </header>

            <div className="evidence-toolbar">
              <label className="search-field">
                <Search aria-hidden="true" />
                <span className="sr-only">Search evidence</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search names, files, agents…"
                />
                {query ? (
                  <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                    <X aria-hidden="true" />
                  </button>
                ) : null}
              </label>
              <label className="kind-filter">
                <span className="sr-only">Filter by file format</span>
                <select
                  value={kind}
                  onChange={(event) => setKind(event.target.value as ArtifactKind | "all")}
                >
                  {Object.entries(kindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <span className="result-count" aria-live="polite">
                {visibleArtifacts.length} {visibleArtifacts.length === 1 ? "item" : "items"}
              </span>
            </div>

            {error ? (
              <div className="error-banner" role="alert">
                <span>{error}</span>
                <button className="text-button" type="button" onClick={() => void loadEvidence()}>
                  Try again
                </button>
              </div>
            ) : null}

            <section className="evidence-list" aria-label={`${title} artifacts`}>
              <div className="evidence-list__head" aria-hidden="true">
                <span>Evidence</span>
                <span>Context</span>
                <span>Record</span>
                <span />
              </div>
              {loading ? (
                <EvidenceLoading />
              ) : visibleArtifacts.length ? (
                visibleArtifacts.map((artifact) => (
                  <ArtifactRow
                    key={artifact.id}
                    artifact={artifact}
                    selected={artifact.id === selectedId}
                    onSelect={() => setSelectedId(artifact.id)}
                  />
                ))
              ) : (
                <EmptyEvidence
                  view={view}
                  filtered={Boolean(query || kind !== "all")}
                  onReset={() => {
                    setQuery("");
                    setKind("all");
                  }}
                />
              )}
            </section>
          </>
        )}
      </main>

      {selected ? (
        <ArtifactInspector
          artifact={selected}
          groups={groups}
          onClose={() => setSelectedId(null)}
          onChange={replaceArtifact}
          onPurge={(id) => {
            setArtifacts((current) => current.filter((item) => item.id !== id));
            setSelectedId(null);
          }}
        />
      ) : null}
    </div>
  );
}

function Sidebar({
  groups,
  artifacts,
  view,
  open,
  onNavigate,
  onClose,
  onLogout,
}: {
  groups: GroupSummary[];
  artifacts: ArtifactSummary[];
  view: View;
  open: boolean;
  onNavigate: (view: View) => void;
  onClose: () => void;
  onLogout: () => void;
}) {
  const [isMobile, setIsMobile] = useState(false);
  const prGroups = groups.filter((group) => group.kind === "pull_request");
  const taskGroups = groups.filter((group) => group.kind === "task");
  const inboxCount = artifacts.filter(
    (artifact) => !artifact.group && !artifact.archivedAt && artifact.status === "ready",
  ).length;
  const archiveCount = artifacts.filter((artifact) => artifact.archivedAt).length;

  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return (
    <>
      {open ? (
        <button
          className="sidebar-scrim"
          type="button"
          onClick={onClose}
          aria-label="Close navigation"
        />
      ) : null}
      <aside
        aria-hidden={isMobile && !open ? true : undefined}
        inert={isMobile && !open ? true : undefined}
        className={`sidebar ${open ? "sidebar--open" : ""}`}
        aria-label="Evidence room navigation"
      >
        <header className="sidebar__header">
          <div className="brand-lockup">
            <FileCheck2 aria-hidden="true" />
            <span>FILESTORE</span>
          </div>
          <button
            className="icon-button sidebar__close"
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X />
          </button>
          <p>PRIVATE EVIDENCE ROOM</p>
        </header>
        <nav>
          <NavButton
            active={view.type === "inbox"}
            icon={<Inbox />}
            label="Inbox"
            count={inboxCount}
            onClick={() => onNavigate({ type: "inbox" })}
          />
          <NavSection
            label="Pull requests"
            icon={<GitPullRequest />}
            groups={prGroups}
            view={view}
            onNavigate={onNavigate}
          />
          <NavSection
            label="Projects & tasks"
            icon={<FolderKanban />}
            groups={taskGroups}
            view={view}
            onNavigate={onNavigate}
          />
          <div className="nav-divider" />
          <NavButton
            active={view.type === "archive"}
            icon={<Archive />}
            label="Archive"
            count={archiveCount}
            onClick={() => onNavigate({ type: "archive" })}
          />
          <NavButton
            active={view.type === "keys"}
            icon={<KeyRound />}
            label="Agent keys"
            onClick={() => onNavigate({ type: "keys" })}
          />
        </nav>
        <footer className="sidebar__footer">
          <p>
            <span className="live-dot" /> SYSTEM READY
          </p>
          <button className="text-button" type="button" onClick={onLogout}>
            <LogOut aria-hidden="true" /> Sign out
          </button>
        </footer>
      </aside>
    </>
  );
}

function NavSection({
  label,
  icon,
  groups,
  view,
  onNavigate,
}: {
  label: string;
  icon: React.ReactNode;
  groups: GroupSummary[];
  view: View;
  onNavigate: (view: View) => void;
}) {
  return (
    <details className="nav-section" open>
      <summary>
        {icon}
        <span>{label}</span>
        <span className="nav-section__count">{groups.length}</span>
      </summary>
      <div>
        {groups.length ? (
          groups.map((group) => (
            <button
              key={group.id}
              className={view.type === "group" && view.groupId === group.id ? "active" : ""}
              type="button"
              onClick={() => onNavigate({ type: "group", groupId: group.id })}
            >
              <span className="nav-group__label">{group.title}</span>
              <small>{group.artifactCount}</small>
            </button>
          ))
        ) : (
          <p>Nothing filed yet</p>
        )}
      </div>
    </details>
  );
}

function NavButton({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button className={`nav-button ${active ? "active" : ""}`} type="button" onClick={onClick}>
      {icon}
      <span>{label}</span>
      {count !== undefined ? <small>{count}</small> : null}
    </button>
  );
}

function EmptyEvidence({
  view,
  filtered,
  onReset,
}: {
  view: View;
  filtered: boolean;
  onReset: () => void;
}) {
  return (
    <div className="empty-state">
      {view.type === "archive" ? <Archive aria-hidden="true" /> : <Inbox aria-hidden="true" />}
      <p className="folio">NO RECORDS FOUND</p>
      <h2>
        {filtered
          ? "Nothing matches this filter"
          : view.type === "archive"
            ? "The archive is clear"
            : "Nothing waiting here"}
      </h2>
      <p>
        {filtered
          ? "Try a broader term or include every file format."
          : "Evidence uploaded by agents will appear here automatically."}
      </p>
      {filtered ? (
        <button className="button button--secondary" type="button" onClick={onReset}>
          Clear filters
        </button>
      ) : null}
    </div>
  );
}

function EvidenceLoading() {
  return (
    <div className="loading-lines" role="status" aria-label="Loading evidence">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

function AppLoading() {
  return (
    <main className="app-loading">
      <FileCheck2 aria-hidden="true" />
      <span>Opening evidence room…</span>
    </main>
  );
}
