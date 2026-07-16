import { Check, Copy, KeyRound, Plus, ShieldCheck, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { type AgentKeySummary, api } from "./api";
import { formatDate } from "./utils";

export function KeyManager() {
  const [keys, setKeys] = useState<AgentKeySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .keys()
      .then((items) => {
        if (active) setKeys(items);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load agent keys");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const created = await api.createKey(name);
      setKeys((current) => [created, ...current]);
      setCreatedKey(created.key);
      setName("");
      setShowCreate(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create key");
    }
  }

  async function revoke(key: AgentKeySummary) {
    if (
      !window.confirm(`Revoke access for “${key.name}”? Existing CLI sessions will stop working.`)
    )
      return;
    try {
      const revoked = await api.revokeKey(key.id);
      setKeys((current) => current.map((item) => (item.id === key.id ? revoked : item)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke key");
    }
  }

  async function copyKey() {
    if (!createdKey) return;
    await navigator.clipboard.writeText(createdKey);
    setCopied(true);
  }

  return (
    <div className="keys-page">
      <header className="page-heading keys-heading">
        <div>
          <p className="folio">ACCESS REGISTER / OWNER ONLY</p>
          <h1>Agent keys</h1>
          <p>Named credentials for agents that submit and organise evidence.</p>
        </div>
        <button
          className="button button--primary"
          type="button"
          onClick={() => setShowCreate(true)}
        >
          <Plus aria-hidden="true" /> New agent key
        </button>
      </header>

      <div className="access-note">
        <ShieldCheck aria-hidden="true" />
        <p>
          Agent keys can upload, edit, regroup, archive, and restore every artifact. Only the owner
          can create keys or permanently purge files.
        </p>
      </div>

      {showCreate ? (
        <form className="create-key-form" onSubmit={create}>
          <div>
            <label htmlFor="key-name">Key name</label>
            <p>Name the agent or environment—not a person’s secret.</p>
          </div>
          <input
            id="key-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Codex · MacBook"
            required
          />
          <button className="button button--primary" type="submit">
            Create key
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={() => setShowCreate(false)}
            aria-label="Cancel"
          >
            <X aria-hidden="true" />
          </button>
        </form>
      ) : null}

      {createdKey ? (
        <section className="new-key" aria-labelledby="new-key-title">
          <div>
            <p className="eyebrow">COPY THIS NOW</p>
            <h2 id="new-key-title">Your new key is ready</h2>
            <p>It will not be shown again.</p>
          </div>
          <code>{createdKey}</code>
          <button className="button button--secondary" type="button" onClick={copyKey}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? "Copied" : "Copy key"}
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={() => setCreatedKey(null)}
            aria-label="Dismiss key"
          >
            <X aria-hidden="true" />
          </button>
        </section>
      ) : null}

      {error ? (
        <div className="error-banner" role="alert">
          {error}
        </div>
      ) : null}
      {loading ? (
        <div className="loading-lines" role="status" aria-label="Loading agent keys">
          <i />
          <i />
          <i />
        </div>
      ) : (
        <div className="key-register">
          <div className="key-register__head" aria-hidden="true">
            <span>Credential</span>
            <span>Created</span>
            <span>Last used</span>
            <span>Status</span>
            <span />
          </div>
          {keys.length === 0 ? (
            <div className="empty-state empty-state--keys">
              <KeyRound aria-hidden="true" />
              <h2>No agent keys yet</h2>
              <p>
                Create one, then configure an agent with <strong>filestore auth set</strong>.
              </p>
            </div>
          ) : (
            keys.map((key) => (
              <article className="key-row" key={key.id}>
                <div className="key-row__name">
                  <KeyRound aria-hidden="true" />
                  <strong>{key.name}</strong>
                </div>
                <time dateTime={key.createdAt}>{formatDate(key.createdAt)}</time>
                <span>{formatDate(key.lastUsedAt)}</span>
                <span className={`status ${key.revokedAt ? "status--revoked" : "status--active"}`}>
                  {key.revokedAt ? "Revoked" : "Active"}
                </span>
                {!key.revokedAt ? (
                  <button
                    className="text-button text-button--danger"
                    type="button"
                    onClick={() => void revoke(key)}
                  >
                    Revoke
                  </button>
                ) : (
                  <span />
                )}
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}
