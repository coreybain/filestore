import { ArrowRight, FileCheck2, LockKeyhole } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "./api";

interface LoginProps {
  onSuccess: () => void;
}

export function Login({ onSuccess }: LoginProps) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.login(password);
      onSuccess();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-masthead" aria-labelledby="login-title">
        <div className="brand-lockup brand-lockup--large">
          <FileCheck2 aria-hidden="true" />
          <span>FILESTORE</span>
        </div>
        <div className="login-copy">
          <p className="eyebrow">PRIVATE EVIDENCE ROOM</p>
          <h1 id="login-title">The work, preserved.</h1>
          <p>
            Review screenshots, recordings, documents, and logs submitted by your agents—each
            attached to the work it proves.
          </p>
        </div>
        <p className="login-footnote">One owner. Named agent keys. Stable evidence links.</p>
      </section>

      <section className="login-form-wrap" aria-label="Owner sign in">
        <form className="login-form" onSubmit={submit}>
          <LockKeyhole className="login-mark" aria-hidden="true" />
          <p className="folio">OWNER ACCESS / 01</p>
          <h2>Enter the room</h2>
          <p className="muted">Use the owner password configured for this FileStore.</p>
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            aria-describedby={error ? "login-error" : undefined}
          />
          {error ? (
            <p className="form-error" id="login-error" role="alert">
              {error}
            </p>
          ) : null}
          <button
            className="button button--primary login-submit"
            type="submit"
            disabled={submitting}
          >
            {submitting ? "Checking…" : "Continue"}
            {!submitting ? <ArrowRight size={17} aria-hidden="true" /> : null}
          </button>
        </form>
      </section>
    </main>
  );
}
