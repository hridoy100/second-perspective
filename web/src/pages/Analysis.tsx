import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { fetchNarrative, type NarrativeCodes, type NarrativeData, type NarrativeRow } from "../lib/api";
import { scenarioById } from "../scenarios";

// Researcher view: did participants' rewrites tell the story in a healthier way than their original thoughts, and
// did that differ between the text and the video version? One row per measure, with an arrow from the average
// original thought to the average rewrite on that measure's own scale; then every thought and its rewrite.
// Narrative codes come from the `analysis` function (an LLM coding each text blind to version and to original vs
// rewrite); belief and thinking traps are the study's own ratings and AI checks.

const TOKEN_KEY = "bt.adminToken";

type Dim = {
  id: string;
  label: string;
  /** What the scale measures, in plain words. */
  question: string;
  min: number;
  max: number;
  /** Words at the two ends of the scale. */
  low: string;
  high: string;
  /** -1 when lower is better, 1 when higher is better. */
  better: -1 | 1;
  before: (r: NarrativeRow) => number | null;
  after: (r: NarrativeRow) => number | null;
};

type CodeKey = keyof Omit<NarrativeCodes, "note">;
const code = (c: NarrativeCodes | null | undefined, k: CodeKey) => (c ? c[k] : null);

const DIMS: Dim[] = [
  { id: "belief", label: "Belief in the thought", question: "How much they believed their original thought, before and after rewriting it (their own rating)",
    min: 1, max: 10, low: "not at all", high: "completely", better: -1, before: (r) => r.belief_before, after: (r) => r.belief_after },
  { id: "permanence", label: "Permanence", question: "Does the setback sound temporary, or permanent and about everything?",
    min: 0, max: 3, low: "temporary", high: "permanent", better: -1,
    before: (r) => code(r.thought_codes, "permanence"), after: (r) => code(r.rewrite_codes, "permanence") },
  { id: "self_blame", label: "Self-blame", question: "Is it put down to circumstances, or to their own worth?",
    min: 0, max: 3, low: "circumstances", high: "my own worth", better: -1,
    before: (r) => code(r.thought_codes, "self_blame"), after: (r) => code(r.rewrite_codes, "self_blame") },
  { id: "agency", label: "Agency", question: "Is there a way forward?",
    min: 0, max: 3, low: "none", high: "a clear next step", better: 1,
    before: (r) => code(r.thought_codes, "agency"), after: (r) => code(r.rewrite_codes, "agency") },
  { id: "traps", label: "Thinking traps", question: "How many thinking traps the AI found (in the thought, and still in the rewrite)",
    min: 0, max: 4, low: "none", high: "4", better: -1, before: (r) => r.traps_before, after: (r) => r.traps_after },
  { id: "absolutes", label: "Absolute words", question: "Words like never, always, everything",
    min: 0, max: 4, low: "none", high: "4", better: -1,
    before: (r) => code(r.thought_codes, "absolutes"), after: (r) => code(r.rewrite_codes, "absolutes") },
];

const VERSIONS = [
  { id: "text", label: "Text" },
  { id: "video", label: "Video" },
] as const;

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Average before and after for the thoughts that have both values. */
function summary(rows: NarrativeRow[], dim: Dim) {
  const pairs = rows
    .map((r) => [dim.before(r), dim.after(r)] as const)
    .filter((p): p is readonly [number, number] => p[0] !== null && p[1] !== null);
  return { n: pairs.length, before: mean(pairs.map((p) => p[0])), after: mean(pairs.map((p) => p[1])) };
}

/** "1.3 better", "0.5 worse" or "no change", in the measure's own units. */
function changeWords(dim: Dim, before: number | null, after: number | null) {
  if (before === null || after === null) return { text: "no data", tone: "none" as const };
  const gain = (after - before) * dim.better;
  if (Math.abs(gain) < 0.05) return { text: "no change", tone: "same" as const };
  return { text: `${Math.abs(gain).toFixed(1)} ${gain > 0 ? "better" : "worse"}`, tone: gain > 0 ? ("up" as const) : ("down" as const) };
}

export default function Analysis() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? "");
  const [input, setInput] = useState("");
  const [data, setData] = useState<NarrativeData | null>(null);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [exclude, setExclude] = useState("test");
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  async function load(t: string) {
    setErr("");
    setStatus("Loading…");
    try {
      let d = await fetchNarrative(t);
      // Code any new thoughts and rewrites, a batch per call, until none are left (or a call codes nothing).
      while (d.pending > 0 && d.coded > 0) {
        setStatus(`Coding new texts… ${d.pending} left`);
        d = await fetchNarrative(t);
      }
      sessionStorage.setItem(TOKEN_KEY, t);
      setToken(t);
      setData(d);
      setStatus(d.pending > 0 ? `${d.pending} texts could not be coded yet. Reload to try again.` : "");
    } catch (e) {
      setStatus("");
      setErr(e instanceof Error ? e.message : "Could not load the analysis.");
      if (e instanceof Error && /forbidden/i.test(e.message)) {
        sessionStorage.removeItem(TOKEN_KEY);
        setToken("");
      }
    }
  }

  useEffect(() => {
    if (token) void load(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo(() => {
    const words = exclude.toLowerCase().split(",").map((w) => w.trim()).filter(Boolean);
    return (data?.rows ?? []).filter((r) => !words.some((w) => (r.participant ?? "").toLowerCase().includes(w)));
  }, [data, exclude]);

  if (!data) {
    return (
      <div className="card narrow analysis-login">
        <h1>Narrative analysis</h1>
        <p className="muted">For researchers. Enter the admin token to load the study data.</p>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (input.trim()) void load(input.trim());
          }}
        >
          <label className="field-label" htmlFor="admin-token">Admin token</label>
          <div className="row" style={{ gap: 8 }}>
            <input id="admin-token" type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
            <button type="submit" disabled={!input.trim() || !!status}>Load</button>
          </div>
        </form>
        {status && <p className="muted small" role="status">{status}</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <p className="small"><Link to="/">Back to the study</Link></p>
      </div>
    );
  }

  const rewritten = rows.filter((r) => r.rewrite);
  const listed = (showAll ? rows : rewritten).slice().sort((a, b) =>
    (a.participant ?? "").localeCompare(b.participant ?? "") || (a.round ?? 0) - (b.round ?? 0));
  const people = new Set(rows.map((r) => r.participant_id)).size;
  const byVersion = (v: "text" | "video") => rewritten.filter((r) => r.condition === v);

  function downloadCsv() {
    const keys: CodeKey[] = ["permanence", "self_blame", "agency", "absolutes"];
    const cols = ["participant", "search", "writing_help", "suggestions_shown", "suggestions_accepted", "severity_first", "severity_final", "condition", "round", "scenario", "thought", "rewrite", "belief_before", "belief_after", "traps_before", "traps_after",
      ...keys.flatMap((k) => [`${k}_before`, `${k}_after`])];
    const esc = (v: unknown) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const lines = rows.map((r) =>
      [r.participant, r.enhance === null ? "" : r.enhance ? "enhanced" : "original", r.writing_help, r.suggestions_shown, r.suggestions_accepted, r.severity_first, r.severity_final, r.condition, r.round, r.scenario, r.thought, r.rewrite, r.belief_before, r.belief_after, r.traps_before, r.traps_after,
        ...keys.flatMap((k) => [code(r.thought_codes, k), code(r.rewrite_codes, k)])].map(esc).join(","));
    const blob = new Blob([[cols.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "narrative-analysis.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="analysis">
      <header className="page-head analysis-head">
        <div>
          <h1>Narrative analysis</h1>
          <p className="lead">
            Did participants' rewrites describe the setback in a healthier way than their original thoughts, and was
            that different with videos?
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="secondary btn-sm" onClick={() => void load(token)}>Reload</button>
          <button type="button" className="secondary btn-sm" onClick={downloadCsv}>Download CSV</button>
          <button
            type="button"
            className="secondary btn-sm"
            onClick={() => {
              sessionStorage.removeItem(TOKEN_KEY);
              setToken("");
              setData(null);
            }}
          >
            Forget token
          </button>
        </div>
      </header>
      {status && <p className="muted small" role="status">{status}</p>}

      <div className="analysis-filters">
        <span>
          <strong>{people}</strong> participants · <strong>{rewritten.length}</strong> of {rows.length} thoughts were rewritten
          (text {byVersion("text").length}, video {byVersion("video").length})
        </span>
        <label>
          Leave out names containing
          <input value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="test, pilot" />
        </label>
      </div>

      <section className="card change-card">
        <div className="change-head">
          <h2>Average change from original thought to rewrite</h2>
          <div className="change-legend">
            <span><span className="lg-dot hollow" /> original thought</span>
            <span><span className="lg-dot" /> rewrite</span>
            <span><span className="lg-arrow up" /> healthier</span>
            <span><span className="lg-arrow down" /> less healthy</span>
          </div>
        </div>
        <div className="change-grid" role="table" aria-label="Average change per measure and version">
          {DIMS.map((dim) => (
            <Fragment key={dim.id}>
              <div className="change-dim" role="rowheader">
                <strong>{dim.label}</strong>
                <span>{dim.question}</span>
              </div>
              <div className="change-tracks" role="cell">
                {VERSIONS.map((v) => {
                  const s = summary(byVersion(v.id), dim);
                  const c = changeWords(dim, s.before, s.after);
                  return (
                    <div key={v.id} className="change-track">
                      <span className="change-version">{v.label}</span>
                      <Track dim={dim} before={s.before} after={s.after} tone={c.tone} />
                      <span className={`change-result ${c.tone}`}>
                        {c.text}
                        <span className="change-n">{s.n} {s.n === 1 ? "thought" : "thoughts"}</span>
                      </span>
                    </div>
                  );
                })}
                <div className="change-ends">
                  <span>{dim.min} · {dim.low}</span>
                  <span>{dim.high} · {dim.max}</span>
                </div>
              </div>
            </Fragment>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="change-head">
          <h2>Each thought and its rewrite</h2>
          <label className="small muted">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Also show thoughts that weren't rewritten
          </label>
        </div>
        {listed.length === 0 ? (
          <p className="muted">No rewritten thoughts yet.</p>
        ) : (
          <table className="thought-table">
            <thead>
              <tr>
                <th>Participant</th>
                <th>Version</th>
                <th>Original thought → rewrite</th>
                <th>Permanence</th>
                <th>Self-blame</th>
                <th>Agency</th>
                <th>Belief</th>
              </tr>
            </thead>
            <tbody>
              {listed.map((r) => (
                <Fragment key={r.entry_id}>
                  <tr
                    className={selected === r.entry_id ? "selected" : ""}
                    onClick={() => setSelected(selected === r.entry_id ? null : r.entry_id)}
                  >
                    <td>{r.participant ?? "Unknown"}</td>
                    <td>{r.condition === "video" ? "Video" : "Text"}</td>
                    <td>
                      <div className="thought-cell">
                        <span className="t-orig">“{r.thought}”</span>
                        {r.rewrite ? <span className="t-new">→ “{r.rewrite}”</span> : <span className="muted small">not rewritten</span>}
                      </div>
                    </td>
                    {(["permanence", "self_blame", "agency", "belief"] as const).map((k) => {
                      const dim = DIMS.find((d) => d.id === k)!;
                      return <td key={k}><Step dim={dim} a={dim.before(r)} b={dim.after(r)} /></td>;
                    })}
                  </tr>
                  {selected === r.entry_id && (
                    <tr className="thought-detail">
                      <td colSpan={7}>
                        <Detail row={r} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <p className="muted small analysis-method">
        Permanence, self-blame and agency were scored 0–3 by {data.coder}, one text at a time, without knowing the version
        or whether a text was an original or a rewrite. Absolute words use the list from Al-Mosaiwi &amp; Johnstone (2018).
        Check a sample by hand before reporting these scores. With few thoughts per version, read the averages as a
        description, not as evidence.
      </p>
    </div>
  );
}

/** One measure's scale with an arrow from the average original thought to the average rewrite. */
function Track(props: { dim: Dim; before: number | null; after: number | null; tone: "up" | "down" | "same" | "none" }) {
  const { dim, before, after } = props;
  const pct = (v: number) => ((v - dim.min) / (dim.max - dim.min)) * 100;
  return (
    <div className="track">
      <div className="track-line" />
      {before !== null && after !== null && (
        <>
          <div
            className={`track-arrow ${props.tone}`}
            style={{ left: `${Math.min(pct(before), pct(after))}%`, width: `${Math.abs(pct(after) - pct(before))}%` }}
            data-dir={after >= before ? "right" : "left"}
          />
          <span className="track-dot hollow" style={{ left: `${pct(before)}%` }} title={`Original: ${before.toFixed(1)}`}>
            <span className="track-val">{before.toFixed(1)}</span>
          </span>
          <span className={`track-dot ${props.tone}`} style={{ left: `${pct(after)}%` }} title={`Rewrite: ${after.toFixed(1)}`}>
            <span className="track-val">{after.toFixed(1)}</span>
          </span>
        </>
      )}
    </div>
  );
}

/** "3 → 1" for one thought, coloured by whether it moved the healthy way. */
function Step(props: { dim: Dim; a: number | null; b: number | null }) {
  const { a, b, dim } = props;
  if (a === null) return <span className="muted">–</span>;
  if (b === null) return <span className="step-val">{a}</span>;
  const gain = (b - a) * dim.better;
  return (
    <span className={`step-val ${gain > 0 ? "up" : gain < 0 ? "down" : "same"}`}>
      {a} → {b}
    </span>
  );
}

function Detail({ row }: { row: NarrativeRow }) {
  return (
    <div className="analysis-compare">
      <TextWithCodes title="Original thought" text={row.thought} codes={row.thought_codes} traps={row.traps_before} belief={row.belief_before} />
      <TextWithCodes title="Final rewrite" text={row.rewrite} codes={row.rewrite_codes} traps={row.traps_after} belief={row.belief_after} />
      <p className="muted small" style={{ gridColumn: "1 / -1", margin: 0 }}>
        Situation: {scenarioById(row.scenario)?.label ?? (row.scenario === "own" ? "their own" : row.scenario ?? "unknown")}
      </p>
    </div>
  );
}

function TextWithCodes(props: { title: string; text: string | null; codes: NarrativeCodes | null; traps: number | null; belief: number | null }) {
  return (
    <div className="analysis-text">
      <h3>{props.title}</h3>
      {props.text ? <blockquote>“{props.text}”</blockquote> : <p className="muted">No rewrite.</p>}
      <dl className="code-list">
        <div><dt>Belief</dt><dd>{props.belief ?? "–"}</dd></div>
        <div><dt>Permanence</dt><dd>{props.codes?.permanence ?? "–"}</dd></div>
        <div><dt>Self-blame</dt><dd>{props.codes?.self_blame ?? "–"}</dd></div>
        <div><dt>Agency</dt><dd>{props.codes?.agency ?? "–"}</dd></div>
        <div><dt>Traps</dt><dd>{props.traps ?? "–"}</dd></div>
        <div><dt>Absolute words</dt><dd>{props.codes?.absolutes ?? "–"}</dd></div>
      </dl>
      {props.codes?.note && <p className="muted small">Scorer's note: {props.codes.note}</p>}
    </div>
  );
}
