import { useEffect, useRef, useState } from "react";
import { logEvent, writeAssist } from "../lib/api";
import type { DroppedSuggestion, Severity, SuggestPacing, WritingHelp, WritingLog, WritingSuggestion } from "../types";

// Under the thought box: once the participant pauses, a "Suggestions loading…" spinner and then up to two
// suggestions (when their group has writing suggestions), and, for researchers testing,
// the draft's severity score. When suggestions appear is set in Settings (SuggestPacing): the pause after typing
// stops, the least time between rounds, how many to show, and how many words come first.
// Which style the suggestions follow (clearer / gentler / negative) is set per participant; the prompts are in
// supabase/functions/_shared/prompts.ts (WRITING_STYLES).

const MIN_LOADING_MS = 900; // keep the spinner up long enough to read, so it doesn't flicker

function fitsDraft(s: WritingSuggestion, draft: string) {
  return s.kind === "append" ? draft === s.from && s.to.startsWith(draft) : draft.includes(s.from);
}

function editDetails(s: WritingSuggestion) {
  return s.kind === "append"
    ? { kind: s.kind, from: "", to: s.to.slice(s.from.length) }
    : { from: s.from, to: s.to };
}

/** What the page sends with the reframe request; `scoredText` is the text the last severity belongs to. */
export type WritingTrack = WritingLog & { scoredText: string };
export const newWritingTrack = (): WritingTrack => ({ shown: 0, accepted: [], severity_first: null, severity_final: null, scoredText: "" });

export default function WritingAssist(props: {
  participantId: string;
  situation: string;
  text: string;
  help: WritingHelp;
  showSeverity: boolean;
  pacing: SuggestPacing;
  track: WritingTrack;
  onApply: (next: string) => void;
}) {
  const { participantId, situation, text, help, showSeverity, pacing, track } = props;
  const [suggestions, setSuggestions] = useState<WritingSuggestion[]>([]);
  const [severity, setSeverity] = useState<Severity | null>(null);
  const [dropped, setDropped] = useState<DroppedSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const latest = useRef(text);
  latest.current = text;
  const seen = useRef(new Set<string>()); // suggestions already counted as shown
  const dismissed = useRef(new Set<string>());
  const active = help !== "off" || showSeverity;

  const lastRound = useRef(0); // when the last round started
  const lastAsked = useRef(""); // the text it was for
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!active) return;
    // Suggestions whose words are no longer in the text are stale.
    setSuggestions((cur) => cur.filter((s) => fitsDraft(s, text)));
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    if (words < pacing.minWords || text === lastAsked.current) return;
    let timer = 0;
    const run = async () => {
      // Not more often than one round per cooldown: wait out the rest of it (typing again restarts the pause).
      const wait = lastRound.current + pacing.cooldown * 1000 - Date.now();
      if (wait > 0) {
        timer = window.setTimeout(run, wait);
        return;
      }
      const asked = latest.current;
      lastRound.current = Date.now();
      lastAsked.current = asked;
      setLoading(true);
      const r = await writeAssist({ participant_id: participantId, situation, text: asked, severity: showSeverity });
      const rest = lastRound.current + MIN_LOADING_MS - Date.now();
      if (rest > 0) await new Promise((ok) => setTimeout(ok, rest));
      if (!mounted.current || lastAsked.current !== asked) return;
      setLoading(false);
      const now = latest.current;
      if (r.severity && now === asked) {
        if (track.severity_first === null) track.severity_first = r.severity.score;
        track.severity_final = r.severity.score;
        track.scoredText = asked;
      }
      if (now === asked) {
        setSeverity(r.severity);
        setDropped(r.dropped ?? []);
      }
      // If they typed on meanwhile, keep the suggestions whose words are still there.
      const fresh = r.suggestions
        .filter((s) => !dismissed.current.has(`${s.from}→${s.to}`) && fitsDraft(s, now))
        .slice(0, pacing.max);
      for (const s of fresh) {
        const key = `${s.from}→${s.to}`;
        if (!seen.current.has(key)) {
          seen.current.add(key);
          track.shown += 1;
          logEvent(participantId, null, "writing_suggestion_shown", { ...editDetails(s), severity: s.severity, help, pacing });
        }
      }
      setSuggestions(fresh);
    };
    timer = window.setTimeout(run, pacing.delay * 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, active, pacing.delay, pacing.cooldown, pacing.max, pacing.minWords]);

  const offering = help !== "off"; // the participant's group gets suggestions (not just the researcher's score)
  if (!active || (!suggestions.length && !(offering && loading) && !(showSeverity && (severity || loading)))) return null;

  function apply(s: WritingSuggestion) {
    if (!fitsDraft(s, text)) return;
    const at = text.indexOf(s.from);
    const edit = editDetails(s);
    track.accepted.push(edit);
    logEvent(participantId, null, "writing_suggestion_accept", { ...edit, severity: s.severity, help });
    setSuggestions((cur) => cur.filter((x) => x !== s));
    props.onApply(text.slice(0, at) + s.to + text.slice(at + s.from.length));
  }

  function dismiss(s: WritingSuggestion) {
    dismissed.current.add(`${s.from}→${s.to}`);
    setSuggestions((cur) => cur.filter((x) => x !== s));
  }

  return (
    <div className="writing-assist" aria-live="polite">
      {offering && loading && (
        <p className="wa-loading small" role="status">
          <span className="wa-spinner" aria-hidden="true" /> Suggestions loading…
        </p>
      )}
      {suggestions.filter((s) => fitsDraft(s, text)).map((s) => (
        <div key={`${s.from}→${s.to}`} className="wa-suggestion">
          <span className="wa-text">
            {s.kind === "append" ? (
              <><span className="wa-label">Continue with</span> “<span className="wa-to">{s.to.slice(s.from.length).trimStart()}</span>”</>
            ) : (
              <><span className="wa-label">Suggestion</span> replace “<span className="wa-from">{s.from}</span>” with “<span className="wa-to">{s.to}</span>”</>
            )}
            {showSeverity && <span className="wa-sev"> → severity {s.severity}</span>}
          </span>
          <span className="wa-actions">
            <button type="button" className="secondary btn-sm" onClick={() => apply(s)}>{s.kind === "append" ? "Add" : "Use"}</button>
            <button type="button" className="link wa-dismiss" aria-label="Dismiss suggestion" onClick={() => dismiss(s)}>×</button>
          </span>
        </div>
      ))}
      {showSeverity && (
        <p className="wa-severity small">
          {severity ? (
            <>
              <strong>Severity {severity.score}/10</strong> · permanence {severity.permanence} · self-blame {severity.self_blame} ·
              agency {severity.agency} · word intensity {severity.intensity}
            </>
          ) : (
            "Scoring…"
          )}
          <span className="muted"> · researcher view</span>
          {dropped.map((d) => (
            <span key={`${d.from}→${d.to}`} className="wa-dropped">
              Dropped {d.kind === "append" ? `continuation “${d.to.slice(d.from.length).trimStart()}”` : `“${d.from}” → “${d.to}”`}: {d.reason}
              {d.severity !== null && ` (severity ${d.severity}, word intensity ${d.intensity})`}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
