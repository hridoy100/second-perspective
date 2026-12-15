import { SHOW_DIARY } from "../lib/features";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  formatSessionMarkdown,
  getLastResult,
  getParticipant,
  getResearcherNotes,
  getSessionLog,
  setResearcherNotes,
} from "../lib/session";
import { conditionFor } from "../types";

const PROBES_BY_PATH: Record<string, { title: string; probes: string[] }> = {
  "/": {
    title: "1. Intro, Consent & Warm-up (8 min)",
    probes: [
      "Remind them: we're testing the prototype, not you; use a low-stakes or example situation; you can skip or stop anytime.",
      "Confirm 18+ and ask permission to record audio for notes.",
      "Warm-up: When something small goes wrong, what do you usually do to think it through?",
      "Warm-up: Have you found it helpful to hear how someone else got through something similar? Where?",
      "Warm-up: What makes advice from others feel useful versus annoying?",
    ],
  },
  "/write": {
    title: "3–4. Thought Capture (Think Aloud)",
    probes: [
      "Prompt think-aloud while picking a situation and rating belief/emotion before.",
      "Note if any wording or rating anchor feels unclear or awkward.",
    ],
  },
  "/result": {
    title: "3–4. Reframe & Video Probes",
    probes: [
      "First reaction: What's your first reaction to this response?",
      "Specificity: Does it feel specific to your situation? What part feels generic?",
      "(Video) What made you decide to watch or skip the clip?",
      "(Video) Does 'Why this story?' convince you it's relevant? What would make it stronger?",
      "(Video) Was the clip a good length? How did you feel about the speaker being a stranger?",
      "(Video) Did the content note / skip / 'not relevant' controls feel sufficient?",
    ],
  },
  "/compare": {
    title: "5. Comparison Probes (5 min)",
    probes: [
      "Which version would you rather use, and why? Would you use either outside this study?",
      "Did seeing someone on video change how much you trusted the reframe?",
      "What could make a video story feel inappropriate or harmful?",
    ],
  },
  "/diary": {
    title: "6. Video-Diary Concept Probes (4 min)",
    probes: [
      "Would you prefer speaking over typing? When?",
      "Any concerns about recording yourself (privacy, how it's interpreted)?",
      "Would you want to review or correct what the system understood before getting a response?",
    ],
  },
  "/done": {
    title: SHOW_DIARY ? "7. Wrap-up (2 min)" : "6. Wrap-up (2 min)",
    probes: [
      "Anything we didn't ask that you think matters?",
      "Export session notes below and write same-day observation notes while fresh.",
    ],
  },
};

export default function ResearcherDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pathname } = useLocation();
  const [notes, setNotes] = useState(() => getResearcherNotes());
  const [copied, setCopied] = useState<string>("");
  const [, setTick] = useState(0);

  // Refresh telemetry slightly when drawer is open
  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 2000);
    return () => window.clearInterval(t);
  }, [open]);

  if (!open) return null;

  const p = getParticipant();
  const last = getLastResult();
  const log = getSessionLog();
  const guide = PROBES_BY_PATH[pathname] ?? PROBES_BY_PATH["/"];
  const activeCondition = p ? conditionFor(p) : null;

  const elapsedMin = p?.startedAt
    ? Math.max(0, Math.round((Date.now() - new Date(p.startedAt).getTime()) / 60000))
    : null;

  function handleNotesChange(val: string) {
    setNotes(val);
    setResearcherNotes(val);
  }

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
      setCopied("Copied markdown notes");
      setTimeout(() => setCopied(""), 2200);
    } catch {
      setCopied("Clipboard unavailable");
    }
  }

  return (
    <aside className="researcher-drawer" aria-label="Researcher companion panel">
      <div className="drawer-head">
        <div>
          <strong>Researcher Companion</strong>
          <span className="muted small"> · Study telemetry &amp; interview guide</span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <a className="btn-sm drawer-link" href="#/analysis" target="_blank" rel="noreferrer">
            Narrative analysis ↗
          </a>
          <a className="btn-sm drawer-link" href="#/videos" target="_blank" rel="noreferrer">
            New videos ↗
          </a>
          <button type="button" className="secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <div className="drawer-grid">
        <div className="drawer-block">
          <div className="drawer-label">Session State</div>
          {p ? (
            <div className="meta-pills">
              <span className="meta-pill">Participant: <strong>{p.name}</strong></span>
              <span className="meta-pill">Order: <strong>{p.order}</strong></span>
              <span className="meta-pill">
                Round: <strong>{p.round}/2</strong> ({activeCondition})
              </span>
              {elapsedMin !== null && <span className="meta-pill">Elapsed: <strong>{elapsedMin} min</strong></span>}
              {last?.result.entry_id && (
                <span className="meta-pill" title={last.result.entry_id}>
                  Entry: <code>{last.result.entry_id.slice(0, 8)}</code>
                </span>
              )}
              <span className="meta-pill">Events logged: <strong>{log.events.length}</strong></span>
            </div>
          ) : (
            <p className="muted small">No active participant session yet.</p>
          )}

          <div className="drawer-label" style={{ marginTop: 12 }}>
            {guide.title}
          </div>
          <ul className="probe-list">
            {guide.probes.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>

        <div className="drawer-block">
          <label className="drawer-notes-label">
            <span className="drawer-label">Live Interview Notes (saved in tab)</span>
            <textarea
              rows={5}
              value={notes}
              onChange={(e) => handleNotesChange(e.target.value)}
              placeholder="Quotes, hesitation points, think-aloud observations, usability/trust issues…"
            />
          </label>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="secondary btn-sm" onClick={downloadMarkdown}>
              Download .md notes
            </button>
            <button type="button" className="secondary btn-sm" onClick={copyMarkdown}>
              Copy .md
            </button>
            {copied && <span className="small muted">{copied}</span>}
          </div>
          {log.events.length > 0 && (
            <details className="drawer-events">
              <summary className="small muted">Recent events ({log.events.length})</summary>
              <ul>
                {log.events
                  .slice(-8)
                  .reverse()
                  .map((ev, i) => (
                    <li key={`${ev.ts}-${i}`}>
                      <code>{ev.ts.slice(11, 19)}</code> <strong>{ev.type}</strong>
                      {ev.payload ? <span className="muted"> {JSON.stringify(ev.payload)}</span> : null}
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </aside>
  );
}
