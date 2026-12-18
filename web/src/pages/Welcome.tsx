import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createParticipant, localPreview } from "../lib/api";
import { clearSessionLog, getGroupChoices, setGroupChoices, setLastResult, setParticipant, setResearcherNotes } from "../lib/session";
import { OFFERED_STYLES, type Order, type WritingHelp } from "../types";
import { DataHandling } from "../components/DataHandling";

export default function Welcome() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState(() => params.get("participant") ?? params.get("name") ?? "");
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [agree, setAgree] = useState(false);
  // Video-first unless a study link says ?order=text-first; researchers can also switch it in the settings panel below.
  const [order, setOrder] = useState<Order>(params.get("order") === "text-first" ? "text-first" : "video-first");
  // Between-subjects groups for this sign-in are chosen in Settings; a study link's ?enhance=on|off and
  // ?help=clearer|gentler|negative set them too.
  useEffect(() => {
    const e = params.get("enhance"), h = params.get("help");
    if (!e && !h) return;
    const cur = getGroupChoices();
    setGroupChoices({
      enhance: e === "on" || e === "off" ? e : cur.enhance,
      help: h === "off" || OFFERED_STYLES.includes(h as WritingHelp) ? (h as WritingHelp) : cur.help,
    });
  }, [params]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copiedLink, setCopiedLink] = useState<string>("");

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !agree || (!localPreview && !code) || busy) return;
    setBusy(true);
    setErr("");
    try {
      const groups = getGroupChoices();
      const { id, enhance: enhanced, writingHelp } = await createParticipant(name.trim(), order, code, {
        enhance: groups.enhance, writing_help: groups.help,
      });
      clearSessionLog();
      setResearcherNotes("");
      setParticipant({ id, name: name.trim(), order, round: 1, startedAt: new Date().toISOString(), enhance: enhanced, writingHelp });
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
    const { enhance, help } = getGroupChoices();
    const extra = (enhance !== "auto" ? `&enhance=${enhance}` : "") + (help !== "off" ? `&help=${help}` : "");
    const url = `${base}#/?order=${linkOrder}${extra}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(linkOrder === "text-first" ? "Copied Text-first link" : "Copied Video-first link");
      setTimeout(() => setCopiedLink(""), 2200);
    } catch {
      setCopiedLink(url);
    }
  }

  return (
    <form onSubmit={start} className="welcome">
      <div className="welcome-intro">
        <p className="eyebrow">HCI research study</p>
        <h1>Another way to see a hard moment.</h1>
        <p className="lead">Try two versions of a guided reflection and tell us which one helped.</p>

        <ol className="welcome-steps" aria-label="Session overview">
          <li><strong>Pick a situation</strong> and write the thought it brings up.</li>
          <li><strong>See a reframe</strong>, in one version with short video clips.</li>
          <li><strong>Rewrite the thought</strong> in your own words.</li>
          <li><strong>Compare</strong> the two versions.</li>
        </ol>

        <p className="welcome-facts">
          <span>20–30 minutes</span>
          <span>Skip anything, stop any time</span>
          <span>Your answers are saved for research</span>
          <span>Not therapy or medical advice</span>
        </p>
      </div>

        <section className="card welcome-form">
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

          <details className="data-details">
            <summary>How your data is handled</summary>
            <DataHandling />
          </details>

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
                <label className={order === "video-first" ? "choice-pill selected" : "choice-pill"}>
                  <input type="radio" name="order" checked={order === "video-first"} onChange={() => setOrder("video-first")} />
                  <span><strong>Video-first (default):</strong> A = video · B = text-only</span>
                </label>
                <label className={order === "text-first" ? "choice-pill selected" : "choice-pill"}>
                  <input type="radio" name="order" checked={order === "text-first"} onChange={() => setOrder("text-first")} />
                  <span><strong>Text-first:</strong> A = text-only · B = video</span>
                </label>
              </div>
              <p className="small muted" style={{ margin: "12px 0 10px" }}>The links also carry the clip search and writing suggestion groups chosen in Settings.</p>
              <div className="copy-links">
                <button type="button" className="secondary btn-sm" onClick={() => copyStudyLink("video-first")}>
                  Copy Video-first URL
                </button>
                <button type="button" className="secondary btn-sm" onClick={() => copyStudyLink("text-first")}>
                  Copy Text-first URL
                </button>
                {copiedLink && <span className="small muted">{copiedLink}</span>}
              </div>
              <p className="small" style={{ margin: "12px 0 0" }}>
                <a href="#/analysis">Narrative analysis</a> <span className="muted">(admin token needed)</span>
              </p>
            </div>
          </details>
        </section>
    </form>
  );
}
