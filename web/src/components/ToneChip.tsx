import { useState } from "react";
import { logEvent, sendToneFeedback, TONE_LABELS, type ToneResult } from "../lib/api";

// How a participant's voice came across (voice_tones), with a quick check: "Right?" Yes, or Not quite and how they
// actually felt. Their answer is saved and a correction replaces the label in what the AI is told.
export default function ToneChip(props: {
  participantId: string;
  entryId: string | null;
  /** Where it was spoken, for the event log. */
  field: string;
  tone: ToneResult;
  /** Shorter wording, for a chat bubble. */
  compact?: boolean;
}) {
  const [state, setState] = useState<"ask" | "fix" | "done">("ask");
  const [label, setLabel] = useState(props.tone.label);
  if (!label) return null;

  function answer(right: boolean, corrected?: string) {
    if (props.tone.id) void sendToneFeedback(props.participantId, props.tone.id, right, corrected);
    logEvent(props.participantId, props.entryId, "voice_tone_feedback", {
      field: props.field, label: props.tone.label, right, corrected: corrected ?? null,
    });
    if (corrected) setLabel(corrected);
    setState("done");
  }

  return (
    <span className="tone-chip small" role="status" title={props.tone.note ?? undefined}>
      {props.compact ? "Sounded " : "Your voice came across as "}
      <strong>{label}</strong>
      {state === "ask" && (
        <>
          {" "}· Right?
          <button type="button" onClick={() => answer(true)}>Yes</button>
          <button type="button" onClick={() => setState("fix")}>Not quite</button>
        </>
      )}
      {state === "fix" && (
        <>
          {" "}· How did you feel?
          <select aria-label="How you felt" defaultValue="" onChange={(e) => e.target.value && answer(false, e.target.value)}>
            <option value="" disabled>Pick one</option>
            {TONE_LABELS.filter((l) => l !== props.tone.label).map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <button type="button" onClick={() => answer(false)}>Skip</button>
        </>
      )}
      {state === "done" && <span className="muted"> · thanks</span>}
    </span>
  );
}
