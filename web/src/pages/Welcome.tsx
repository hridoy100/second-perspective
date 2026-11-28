import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createParticipant, localPreview } from "../lib/api";
import { clearSessionLog, setLastResult, setParticipant, setResearcherNotes } from "../lib/session";
import type { Order } from "../types";

export default function Welcome() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState(() => params.get("participant") ?? params.get("name") ?? "");
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [agree, setAgree] = useState(false);
  // Researchers set the order via ?order=text-first / ?order=video-first, or the settings panel below.
  const [order, setOrder] = useState<Order>(params.get("order") === "video-first" ? "video-first" : "text-first");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copiedLink, setCopiedLink] = useState<string>("");

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !agree || (!localPreview && !code) || busy) return;
    setBusy(true);
    setErr("");
    try {
      const id = await createParticipant(name.trim(), order, code);
      clearSessionLog();
      setResearcherNotes("");
      setParticipant({ id, name: name.trim(), order, round: 1, startedAt: new Date().toISOString() });
      setLastResult(null);
      nav("/write");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start the session.");
    } finally {
      setBusy(false);
    }
  }

  async function copyStudyLink(linkOrder: Order) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}#/?order=${linkOrder}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(linkOrder === "text-first" ? "Copied Text-first link" : "Copied Video-first link");
      setTimeout(() => setCopiedLink(""), 2200);
    } catch {
      setCopiedLink(url);
    }
  }

  return (
    <form onSubmit={start}>
      <section className="card">
        <h1>Second Perspective</h1>
        <p className="tagline">Another way to see a hard moment.</p>
        <p>Try two versions of a guided reflection and tell us what helped.</p>

        <div className="study-flow-grid" aria-label="Session overview">
          <div className="flow-step">
            <span className="flow-num">1</span>
            <div className="flow-title">Pick a situation</div>
          </div>
          <div className="flow-step">
            <span className="flow-num">2</span>
            <div className="flow-title">See a reframe</div>
          </div>
          <div className="flow-step">
            <span className="flow-num">3</span>
            <div className="flow-title">Rewrite it yourself</div>
          </div>
          <div className="flow-step">
            <span className="flow-num">4</span>
            <div className="flow-title">Compare &amp; reflect</div>
          </div>
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <h2>What to expect</h2>
          <ul className="key-points">
            <li><strong>20–30 minutes.</strong> Skip anything or stop any time.</li>
            <li><strong>Saved for research:</strong> what you type, your ratings and clicks.</li>
            <li><strong>Not therapy</strong> or medical advice.</li>
          </ul>
        </section>

        <section className="card">
          <h2>Begin your session</h2>
          <label className="field">
            <span>First name or study alias</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="e.g. Alex or P1"
              autoComplete="off"
              required
            />
          </label>

          {!localPreview && (
            <div className="field access-field">
              <label htmlFor="study-access-code">Study access code</label>
              <div className="access-input">
                <input id="study-access-code" type={showCode ? "text" : "password"} value={code}
                  onChange={e => setCode(e.target.value)} maxLength={256} autoComplete="off"
                  autoCapitalize="none" spellCheck={false} required />
                <button type="button" className="code-visibility"
                  aria-label={showCode ? "Hide access code" : "Show access code"}
                  title={showCode ? "Hide access code" : "Show access code"}
                  aria-controls="study-access-code" onClick={() => setShowCode(v => !v)}>
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                    <circle cx="12" cy="12" r="3" />
                    {showCode && <path d="m3 3 18 18" />}
                  </svg>
                </button>
              </div>
            </div>
          )}

          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>
              I confirm I am <strong>18 or older</strong> and agree to participate in this study.
            </span>
          </label>

          {err && <p role="alert" className="error">{err}</p>}
          <div className="row end" style={{ marginTop: 16 }}>
            <button type="submit" disabled={!name.trim() || !agree || (!localPreview && !code) || busy}>
              {busy ? "Starting session…" : "Begin study →"}
            </button>
          </div>

          <details className="researcher">
            <summary>Researcher settings (order &amp; links)</summary>
            <div className="researcher-body">
              <div className="choice-grid">
                <label className={order === "text-first" ? "choice-pill selected" : "choice-pill"}>
                  <input type="radio" name="order" checked={order === "text-first"} onChange={() => setOrder("text-first")} />
                  <span><strong>Text-first:</strong> A = text-only · B = video</span>
                </label>
                <label className={order === "video-first" ? "choice-pill selected" : "choice-pill"}>
                  <input type="radio" name="order" checked={order === "video-first"} onChange={() => setOrder("video-first")} />
                  <span><strong>Video-first:</strong> A = video · B = text-only</span>
                </label>
              </div>
              <div className="copy-links">
                <button type="button" className="secondary btn-sm" onClick={() => copyStudyLink("text-first")}>
                  Copy Text-first URL
                </button>
                <button type="button" className="secondary btn-sm" onClick={() => copyStudyLink("video-first")}>
                  Copy Video-first URL
                </button>
                {copiedLink && <span className="small muted">{copiedLink}</span>}
              </div>
            </div>
          </details>
        </section>
      </div>
    </form>
  );
}
