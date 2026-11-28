import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  formatSessionMarkdown,
  getParticipant,
  getSessionLog,
  resetSession,
} from "../lib/session";

export default function Done() {
  const nav = useNavigate();
  const p = getParticipant();
  const log = getSessionLog();
  const [confirmReset, setConfirmReset] = useState(false);
  const [copied, setCopied] = useState("");

  const rewrites = log.rounds.filter((r) => r.rewrite);

  function downloadMarkdown() {
    const md = formatSessionMarkdown(p);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const slug = (p?.name ?? "session").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.download = `second-perspective-${slug}-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(formatSessionMarkdown(p));
      setCopied("Copied to clipboard");
      setTimeout(() => setCopied(""), 2200);
    } catch {
      setCopied("Clipboard unavailable");
    }
  }

  function startNewSession() {
    resetSession();
    nav("/");
  }

  return (
    <>
      <section className="card">
        <div className="step-bar">
          <p className="step">Session complete</p>
        </div>
        <h1>Thank you{p ? `, ${p.name.split(" ")[0]}` : ""}!</h1>
        <p>Your responses have been saved.</p>

        {rewrites.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <h2>Your balanced rewrites from this session</h2>
            {rewrites.map((r, i) => (
              <div key={i} className="takeaway-card">
                <p className="muted small" style={{ marginBottom: 4 }}>
                  Version {r.round === 1 ? "A" : "B"} · Original: “{r.thought}”
                </p>
                <p className="rewrite-final">“{r.rewrite}”</p>
              </div>
            ))}
          </div>
        )}

        <div className="row end" style={{ marginTop: 18 }}>
          <button type="button" onClick={startNewSession}>
            Restart / Start a new session
          </button>
        </div>
      </section>

      <section className="card">
        <details>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>
            Researcher tools: export session notes &amp; reset
          </summary>
          <div style={{ marginTop: 14 }}>
            <p className="muted small">
              Export a Markdown summary containing this participant's scenario choices, baseline/after ratings,
              rewrites, questionnaire answers, interaction events ({log.events.length}), and any live notes from the
              Researcher panel.
            </p>
            <div className="row" style={{ marginBottom: 16 }}>
              <button type="button" className="secondary" onClick={downloadMarkdown}>
                Download session .md
              </button>
              <button type="button" className="secondary" onClick={copyMarkdown}>
                Copy Markdown
              </button>
              {copied && <span className="small muted">{copied}</span>}
            </div>

            {!confirmReset ? (
              <button type="button" className="secondary" onClick={() => setConfirmReset(true)}>
                Reset &amp; start new participant session
              </button>
            ) : (
              <div className="callout">
                <p className="small"><strong>Clear current tab session and return to Welcome?</strong></p>
                <div className="row" style={{ marginTop: 8 }}>
                  <button type="button" className="danger btn-sm" onClick={startNewSession}>
                    Yes, restart session
                  </button>
                  <button type="button" className="secondary btn-sm" onClick={() => setConfirmReset(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </details>
      </section>
    </>
  );
}
