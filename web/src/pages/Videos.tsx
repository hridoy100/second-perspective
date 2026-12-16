import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { discoverCall } from "../lib/api";
import { fmtTime as fmt } from "../lib/chapters";
import { SCENARIOS, scenarioById } from "../scenarios";
import { CHAPTER_INFO, type StoryArc, type StoryChapter } from "../types";
import ClipPlayer from "../components/ClipPlayer";

// Researcher page: videos the discover function found on YouTube. When a participant's storyline has a chapter with
// no fitting moment, the site searches YouTube on its own (from the situation card, never the participant's words)
// and queues new videos. Their transcripts come from `python3 scripts/shortlist.py discovered`; the AI then finds and
// screens the moments, which wait here. Nothing reaches participants until it is approved here.

const TOKEN_KEY = "bt.adminToken";
// Same labels as FIELDS in supabase/functions/_shared/support.ts.
// The work field, for internship and job situations (matches FIELDS in the functions).
const WORK_FIELDS = ["Tech / software", "Finance / business", "Engineering", "Science / healthcare", "Creative / media", "Retail / service"];
const HAS_FIELD = (s: string) => s === "internship" || s === "layoff";

type Candidate = {
  id: string;
  video_id: string;
  title: string;
  channel: string;
  start_seconds: number;
  end_seconds: number;
  scenario: string | null;
  score: number;
  reason: string;
  speaker_context: string | null;
  challenge: string;
  how_they_coped: string | null;
  summary: string;
  themes: string[];
  content_warnings: string[];
  arc: StoryArc | null;
  gap: { scenario: string | null; concern: string | null; chapters: string[]; source: string } | null;
};
type Waiting = { video_id: string; title: string; channel: string; duration: number | null; found_by: string | null; note: string | null };
type Gap = {
  id: number;
  created_at: string;
  source: string;
  scenario: string | null;
  concern: string | null;
  field?: string | null;
  chapters: string[];
  status: string;
  queries: string[];
  note: string | null;
};
type ListData = { candidates: Candidate[]; waiting: Waiting[]; gaps: Gap[] };

const cardLabel = (id: string | null) => (id ? scenarioById(id)?.label ?? id : "Own situation");
const chapterNames = (cs: string[]) => cs.map((c) => CHAPTER_INFO[c as StoryChapter]?.label ?? c).join(", ");

function CandidateCard(props: { c: Candidate; token: string; onDone: (id: string, note: string) => void }) {
  const { c } = props;
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(c.start_seconds);
  const [end, setEnd] = useState(c.end_seconds);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setErr("");
    try {
      await discoverCall(props.token, { action: "review", id: c.id, decision, start_seconds: start, end_seconds: end });
      props.onDone(c.id, decision === "approve" ? `Approved “${c.speaker_context || c.title}”: participants can now get it.` : "Rejected.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save the decision.");
      setBusy(false);
    }
  }

  return (
    <article className="card vd-card">
      <div className="row between">
        <div>
          <span className="vd-tag">{cardLabel(c.scenario)}</span>
          <span className="vd-tag">Score {c.score}/5</span>
          {c.gap && <span className="vd-tag muted">For: {chapterNames(c.gap.chapters)}</span>}
          <h3>{c.speaker_context || c.title}</h3>
          <span className="muted small">
            {c.channel} · “{c.title}” · {fmt(c.start_seconds)}–{fmt(c.end_seconds)} ({fmt(c.end_seconds - c.start_seconds)})
          </span>
        </div>
      </div>
      {c.content_warnings.length > 0 && (
        <p className="warning" role="note"><strong>Content note:</strong> {c.content_warnings.join(", ")}</p>
      )}
      <div className="vd-split">
        <div>
          {open ? (
            <ClipPlayer videoId={c.video_id} start={start} end={end} title={c.title} parts={[]} seek={{ t: start, n: 1 }} arc={c.arc} />
          ) : (
            <button
              type="button"
              className="video-preview"
              onClick={() => setOpen(true)}
              style={{ backgroundImage: `linear-gradient(rgba(12, 20, 38, 0.55), rgba(12, 20, 38, 0.7)), url(https://i.ytimg.com/vi/${encodeURIComponent(c.video_id)}/hqdefault.jpg)` }}
            >
              <span className="play-circle" aria-hidden="true">▶</span>
              <span><strong>Watch the moment</strong></span>
            </button>
          )}
        </div>
        <div className="vd-details">
          <p><strong>What happened:</strong> {c.challenge}</p>
          {c.how_they_coped && <p><strong>What helped them:</strong> {c.how_they_coped}</p>}
          <p className="small">{c.summary}</p>
          <p className="small muted"><strong>Why the AI picked it:</strong> {c.reason}</p>
          <div className="vd-times">
            <label>Start (s) <input type="number" min={0} value={start} onChange={(e) => setStart(Number(e.target.value))} /></label>
            <label>End (s) <input type="number" min={1} value={end} onChange={(e) => setEnd(Number(e.target.value))} /></label>
            <a className="small" href={`https://www.youtube.com/watch?v=${encodeURIComponent(c.video_id)}&t=${start}s`} target="_blank" rel="noreferrer">
              Open on YouTube ↗
            </a>
          </div>
          {err && <p className="error" role="alert">{err}</p>}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" disabled={busy} onClick={() => decide("approve")}>Approve</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => decide("reject")}>Reject</button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function Videos() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? "");
  const [input, setInput] = useState("");
  const [data, setData] = useState<ListData | null>(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [scenario, setScenario] = useState(SCENARIOS[0].id);
  const [chapters, setChapters] = useState<StoryChapter[]>(["felt", "turn", "helped"]);
  const [field, setField] = useState("");

  async function load(t: string) {
    setErr("");
    setLoading(true);
    try {
      const d = await discoverCall<ListData>(t, { action: "list" });
      sessionStorage.setItem(TOKEN_KEY, t);
      setToken(t);
      setData(d);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load the videos.");
      if (e instanceof Error && /forbidden/i.test(e.message)) {
        sessionStorage.removeItem(TOKEN_KEY);
        setToken("");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) void load(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function search(e: FormEvent) {
    e.preventDefault();
    setNotice("");
    setErr("");
    try {
      const r = await discoverCall<{ searching: boolean; note: string | null }>(token, { action: "search", scenario, chapters, field: HAS_FIELD(scenario) && field ? field : undefined });
      setNotice(r.searching
        ? `Searching YouTube for “${cardLabel(scenario)}” in the background. Reload in a minute to see the new videos below.`
        : `Not searched: ${r.note}.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not start the search.");
    }
  }

  async function skip(videoId: string) {
    await discoverCall(token, { action: "skip_video", video_id: videoId }).catch(() => undefined);
    setData((d) => d && { ...d, waiting: d.waiting.filter((v) => v.video_id !== videoId) });
  }

  if (!data) {
    return (
      <div className="card narrow analysis-login">
        <h1>New videos</h1>
        <p className="muted">For researchers. Enter the admin token to review videos the site found on YouTube.</p>
        <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) void load(input.trim()); }}>
          <label className="field-label" htmlFor="admin-token">Admin token</label>
          <div className="row" style={{ gap: 8 }}>
            <input id="admin-token" type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
            <button type="submit" disabled={!input.trim() || loading}>{loading ? "Loading…" : "Load"}</button>
          </div>
        </form>
        {err && <p className="error" role="alert">{err}</p>}
        <p className="small"><Link to="/">Back to the study</Link></p>
      </div>
    );
  }

  return (
    <div className="videos-page">
      <div className="row between">
        <div>
          <h1>New videos</h1>
          <p className="muted">
            When a participant's storyline has a chapter with no fitting moment, the site searches YouTube on its own,
            using only the situation card and topic, never what the participant wrote. Nothing here is shown to
            participants until you approve it.
          </p>
        </div>
        <button type="button" className="secondary" onClick={() => load(token)} disabled={loading}>{loading ? "Loading…" : "Reload"}</button>
      </div>
      {notice && <p className="feedback-saved" role="status">{notice}</p>}
      {err && <p className="error" role="alert">{err}</p>}

      <section className="card">
        <h2>Find videos now</h2>
        <form className="vd-search" onSubmit={search}>
          <label>
            Situation{" "}
            <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
              {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          {HAS_FIELD(scenario) && (
            <label>
              Field{" "}
              <select value={field} onChange={(e) => setField(e.target.value)}>
                <option value="">Any</option>
                {WORK_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          )}
          {(Object.keys(CHAPTER_INFO) as StoryChapter[]).map((c) => (
            <label key={c} className="vd-check">
              <input
                type="checkbox"
                checked={chapters.includes(c)}
                onChange={(e) => setChapters(e.target.checked ? [...chapters, c] : chapters.filter((x) => x !== c))}
              />{" "}
              {CHAPTER_INFO[c].label}
            </label>
          ))}
          <button type="submit" disabled={!chapters.length}>Search YouTube</button>
        </form>
      </section>

      <h2>Waiting for review ({data.candidates.length})</h2>
      {data.candidates.length === 0 && <div className="card"><p className="muted">No moments are waiting for review.</p></div>}
      {data.candidates.map((c) => (
        <CandidateCard
          key={c.id}
          c={c}
          token={token}
          onDone={(id, note) => {
            setNotice(note);
            setData((d) => d && { ...d, candidates: d.candidates.filter((x) => x.id !== id) });
          }}
        />
      ))}

      <h2>Waiting for a transcript ({data.waiting.length})</h2>
      <div className="card">
        {data.waiting.length === 0 ? (
          <p className="muted">No videos are waiting.</p>
        ) : (
          <>
            <p className="small">
              YouTube doesn't let the site download other people's captions, so run this on your computer. It sends each
              transcript to the site, and the AI's moments then appear above:
            </p>
            <pre className="vd-cmd">python3 scripts/shortlist.py discovered</pre>
            <ul className="vd-waiting">
              {data.waiting.map((v) => (
                <li key={v.video_id}>
                  <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.video_id)}`} target="_blank" rel="noreferrer">{v.title}</a>
                  <span className="muted small"> · {v.channel}{v.duration ? ` · ${fmt(v.duration)}` : ""}{v.found_by ? ` · found by “${v.found_by}”` : ""}{v.note ? ` · ${v.note}` : ""}</span>
                  <button type="button" className="link small" onClick={() => skip(v.video_id)}>Skip</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <h2>Recent gaps</h2>
      <div className="card table-wrap">
        <table className="vd-gaps">
          <thead>
            <tr><th>When</th><th>From</th><th>Situation</th><th>Missing</th><th>Status</th><th>Searches</th></tr>
          </thead>
          <tbody>
            {data.gaps.map((g) => (
              <tr key={g.id}>
                <td>{new Date(g.created_at).toLocaleString()}</td>
                <td>{g.source}</td>
                <td>{cardLabel(g.scenario)}{g.field ? ` · ${g.field}` : ""}{g.concern && g.concern !== "other" ? ` · ${g.concern}` : ""}</td>
                <td>{chapterNames(g.chapters)}</td>
                <td>{g.status}{g.note ? <span className="muted small"> · {g.note}</span> : null}</td>
                <td className="small">{g.queries.join(" · ")}</td>
              </tr>
            ))}
            {data.gaps.length === 0 && <tr><td colSpan={6} className="muted">No gaps yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
