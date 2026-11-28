import { useEffect, useRef, useState, type ReactNode } from "react";
import CrisisNotice from "./CrisisNotice";
import GhostTextarea, { joinSuggestion } from "./GhostTextarea";
import { logEvent, requestRewriteFeedback, suggestRewrite, type AcceptedSuggestion } from "../lib/api";
import { updateLastRoundRewrite } from "../lib/session";
import { TRAP_INFO } from "../thinkingTraps";
import type { RewriteResult, TrapHint } from "../types";

// "Your turn": the participant does the reframing themselves, with the AI as a coach.
// - Thinking-trap hints: the words in their thought where a trap shows are highlighted, each with one question
//   to rethink those words. This gives them something specific to change instead of a blank box.
// - They rewrite the thought in their own words and get short AI feedback; try again up to 3 times.
//    In the video version, grey AI suggestions appear in the box while writing (Tab to accept). Which ones were accepted is saved
//    with each attempt, so the analysis can separate the participant's words from the AI's.
// Idea from the earlier Cognitive-Reframing prototype's AI companion and Sharma et al. (2023).

const MAX_TRIES = 3;
const MAX_SUGGESTION_CALLS = 25; // per rewrite step; the free AI tier is shared by everyone in the study
const TYPING_PAUSE_MS = 900;

type Suggestion = { text: string; kind: AcceptedSuggestion["kind"]; forText: string };
const ASSESSMENT_LABEL: Record<string, string> = {
  balanced: "Balanced",
  partly: "Getting there",
  not_yet: "Not quite yet",
};

type Attempt = { rewrite: string; result: RewriteResult };

export type YourTurnOutcome = { rewrite?: string; skipped: boolean };

export default function YourTurn(props: {
  participantId: string;
  entryId: string | null;
  thought: string;
  traps: string[]; // thinking traps the AI found in the thought
  trapHints: TrapHint[]; // tailored: the words that show each trap + a question (may be empty)
  /** Grey type-ahead suggestions in the rewrite box. Only the video version has them. */
  writingSuggestions: boolean;
  onDone: (o: YourTurnOutcome) => void;
}) {
  const { participantId, entryId, thought, onDone } = props;
  const hints = trapHintsFor(props.trapHints, props.traps);

  const [stage, setStage] = useState<"rewrite" | "done">("rewrite");
  const [text, setText] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const suggestionRef = useRef<Suggestion | null>(null);
  suggestionRef.current = suggestion;
  const startCache = useRef<string | null>(null); // the full suggestion for an empty box, fetched once
  const dismissedFor = useRef<string | null>(null);
  const calls = useRef(0);
  const shown = useRef(0); // suggestions shown since the last feedback request
  const accepted = useRef<AcceptedSuggestion[]>([]);

  const last = attempts[attempts.length - 1];
  const triesLeft = MAX_TRIES - attempts.length;
  const changedSinceLast = !last || text.trim() !== last.rewrite;

  function skip() {
    logEvent(participantId, entryId, "rewrite_skip", { stage, attempts: attempts.length });
    setStage("done");
    onDone({ skipped: true });
  }

  async function getFeedback() {
    const rewrite = text.trim();
    if (!rewrite || busy) return;
    setBusy(true);
    setErr("");
    try {
      const result = await requestRewriteFeedback({
        participant_id: participantId,
        entry_id: entryId,
        rewrite,
        traps_selected: [],
        suggestions_shown: shown.current,
        suggestions_accepted: accepted.current,
      });
      shown.current = 0;
      accepted.current = [];
      setSuggestion(null);
      setAttempts((a) => [...a, { rewrite, result }]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not get feedback.");
    } finally {
      setBusy(false);
    }
  }

  // Fetch ghost-text suggestions: a full one for an empty box, a continuation after a pause in typing.
  useEffect(() => {
    const current = suggestionRef.current;
    if (!props.writingSuggestions || stage !== "rewrite" || busy || MAX_TRIES - attempts.length <= 0) return;
    if (current && current.forText === text) return; // still showing a valid suggestion (e.g. typing through it)
    if (dismissedFor.current === text) return;
    const kind: Suggestion["kind"] = text.trim() ? "continue" : "start";
    if (kind === "start" && startCache.current) {
      setSuggestion({ text: startCache.current, kind, forText: text });
      return;
    }
    if (kind === "continue" && (text.trim().length < 4 || calls.current >= MAX_SUGGESTION_CALLS)) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      calls.current++;
      const s = (await suggestRewrite({ participant_id: participantId, entry_id: entryId, text })).trimEnd();
      if (cancelled || !s.trim()) return;
      if (kind === "start") startCache.current = s;
      shown.current++;
      setSuggestion({ text: s, kind, forText: text });
    }, kind === "start" ? 0 : TYPING_PAUSE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text, stage, busy, attempts.length, participantId, entryId, props.writingSuggestions]);

  function onType(v: string) {
    // Typing the same letters as the suggestion keeps the rest of it visible; anything else hides it.
    const sug = suggestion;
    if (sug && sug.forText === text && v.length > text.length && v.startsWith(text)) {
      const ghost = joinSuggestion(text, sug.text);
      const typed = v.slice(text.length);
      if (ghost.startsWith(typed)) {
        const rest = ghost.slice(typed.length);
        setSuggestion(rest.trim() ? { ...sug, text: rest, forText: v } : null);
        setText(v);
        return;
      }
    }
    setSuggestion(null);
    setText(v);
  }

  function acceptSuggestion() {
    if (!suggestion) return;
    const next = (text + joinSuggestion(text, suggestion.text)).slice(0, 1000);
    accepted.current.push({ kind: suggestion.kind, text: suggestion.text });
    logEvent(participantId, entryId, "suggestion_accepted", { kind: suggestion.kind, text: suggestion.text });
    setSuggestion(null);
    setText(next);
  }

  function dismissSuggestion() {
    dismissedFor.current = text;
    setSuggestion(null);
  }

  function finish() {
    if (last?.rewrite) updateLastRoundRewrite(last.rewrite, hints.map((h) => h.trap));
    setStage("done");
    onDone({ rewrite: last?.rewrite, skipped: false });
  }

  if (stage === "done") {
    return last ? (
      <section className="card your-turn">
        <div className="step-bar">
          <h2>Your rewritten thought</h2>
          <span className="step-pill">Saved</span>
        </div>
        <p className="rewrite-final">“{last.rewrite}”</p>
      </section>
    ) : null;
  }

  return (
    <section className="card your-turn">
      <div className="step-bar">
        <p className="step">Your turn</p>
        <span className="step-pill">{triesLeft} of {MAX_TRIES} feedback tries left</span>
      </div>

      <h2>Rewrite the thought in your own words</h2>
      <blockquote className="quoted-thought">“{highlight(thought, hints)}”</blockquote>
      <p className="muted small">Make it fairer and more realistic: something you could actually believe.</p>

      {/* Wide screens: writing area on the left, the trap hints beside it (see .your-turn-grid). */}
      <div className={hints.length > 0 ? "your-turn-grid" : undefined}>
      {hints.length > 0 && (
        <div className="trap-hints">
          <p className="trap-hints-title">Where your thought may be harsher than the facts</p>
          {hints.map((h, i) => (
            <div key={i} className="trap-hint">
              <div className="trap-hint-top">
                <span className="trap-name">{TRAP_INFO[h.trap].name}</span>
                {h.words && <span className="trap-words">“{h.words}”</span>}
              </div>
              <p className="trap-question">{h.question}</p>
            </div>
          ))}
          <details
            className="trap-explain"
            onToggle={(e) => {
              if ((e.currentTarget as HTMLDetailsElement).open) logEvent(participantId, entryId, "trap_explain_open");
            }}
          >
            <summary>What are thinking traps?</summary>
            <p>
              Thinking traps are common patterns that make a thought harsher than the facts, such as predicting the
              worst or judging yourself by one event. Spotting one gives you a specific part of the thought to rethink,
              which makes rewriting easier.
            </p>
            <ul>
              {hints.map((h) => (
                <li key={h.trap}>
                  <strong>{TRAP_INFO[h.trap].name}:</strong> {TRAP_INFO[h.trap].meaning}{" "}
                  <span className="muted">e.g. “{TRAP_INFO[h.trap].example}”</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}

        <div className="your-turn-write">
          <div className="field">
            <GhostTextarea
              label="Your rewritten thought"
              rows={3}
              maxLength={1000}
              value={text}
              onChange={onType}
              suggestion={suggestion && suggestion.forText === text ? suggestion.text : null}
              onAccept={acceptSuggestion}
              onDismiss={dismissSuggestion}
              placeholder="e.g. This was disappointing, but one setback doesn't define my whole ability…"
              disabled={busy || triesLeft <= 0}
            />
          </div>

          {last &&
            (last.result.crisis ? (
              <CrisisNotice />
            ) : (
              <div className="callout coach" aria-live="polite">
                <p className="callout-title">
                  AI Coach Feedback (Attempt {attempts.length})
                  {last.result.assessment && (
                    <span className={`assessment ${last.result.assessment}`}>
                      {ASSESSMENT_LABEL[last.result.assessment]}
                    </span>
                  )}
                </p>
                <p>{last.result.feedback}</p>
              </div>
            ))}

          {attempts.length > 1 && (
            <details className="attempt-history">
              <summary>Earlier drafts ({attempts.length - 1})</summary>
              {attempts.slice(0, -1).map((att, idx) => (
                <div key={idx} className="attempt-item">
                  <strong>Draft {idx + 1}:</strong> “{att.rewrite}”
                  {att.result.feedback && <p className="muted small" style={{ marginTop: 4 }}>{att.result.feedback}</p>}
                </div>
              ))}
            </details>
          )}

          {err && <p className="error">{err}</p>}
          <div className="row end" style={{ marginTop: 14 }}>
            {!last && (
              <button type="button" className="secondary" onClick={skip}>
                Skip this part
              </button>
            )}
            {last && (
              <button type="button" className={triesLeft > 0 ? "secondary" : ""} onClick={finish}>
                Keep this version &amp; continue
              </button>
            )}
            {triesLeft > 0 && (
              <button type="button" onClick={getFeedback} disabled={busy || !text.trim() || !changedSinceLast}>
                {busy ? "Reading your rewrite…" : last ? `Get feedback again (${triesLeft} left)` : "Get AI feedback"}
              </button>
            )}
          </div>
          {last && !changedSinceLast && triesLeft > 0 && (
            <p className="muted small" style={{ marginTop: 8 }}>
              Edit your rewrite above to try another draft, or keep this version to proceed to ratings.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** Tailored hints from the AI when available; otherwise a generic question for each detected trap. Max 2. */
function trapHintsFor(tailored: TrapHint[], traps: string[]): TrapHint[] {
  const valid = tailored
    .filter((h) => TRAP_INFO[h.trap?.toLowerCase()])
    .map((h) => ({ ...h, trap: h.trap.toLowerCase() }));
  if (valid.length) return valid.slice(0, 2);
  return traps
    .map((t) => t.toLowerCase())
    .filter((t) => TRAP_INFO[t])
    .slice(0, 2)
    .map((t) => ({ trap: t, words: "", question: TRAP_INFO[t].ask }));
}

/** The thought with the words that show each trap highlighted. */
function highlight(thought: string, hints: TrapHint[]) {
  const spans = hints
    .filter((h) => h.words)
    .map((h) => ({ start: thought.toLowerCase().indexOf(h.words.toLowerCase()), len: h.words.length, trap: h.trap }))
    .filter((x) => x.start >= 0)
    .sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let pos = 0;
  for (const x of spans) {
    if (x.start < pos) continue; // overlapping highlight: keep the first
    out.push(thought.slice(pos, x.start));
    out.push(
      <mark key={x.start} className="trap-mark" title={TRAP_INFO[x.trap].name}>
        {thought.slice(x.start, x.start + x.len)}
      </mark>,
    );
    pos = x.start + x.len;
  }
  out.push(thought.slice(pos));
  return out;
}
