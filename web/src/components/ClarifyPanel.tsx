import { useState } from "react";
import type { Clarification, ClarifyQuestion } from "../types";

// DR2: when the AI thinks a detail is missing, it asks up to two short questions with answers to pick from.
// Every question is optional; "Skip" sends the thought as it is.
export default function ClarifyPanel(props: {
  questions: ClarifyQuestion[];
  busy: boolean;
  onContinue: (answers: Clarification[]) => void;
  onSkip: () => void;
}) {
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [other, setOther] = useState<Record<number, string>>({});
  const [otherOpen, setOtherOpen] = useState<Record<number, boolean>>({});

  const answers: Clarification[] = props.questions.flatMap((q, i) => {
    const a = otherOpen[i] ? (other[i] ?? "").trim() : picked[i];
    return a ? [{ question: q.question, answer: a }] : [];
  });

  return (
    <section className="clarify" aria-labelledby="clarify-title">
      <h3 id="clarify-title">A quick question before I respond</h3>
      <p className="muted small">Pick what fits, or skip. Your answers help the response fit your situation.</p>
      {props.questions.map((q, i) => (
        <fieldset key={i} className="clarify-q">
          <legend>{q.question}</legend>
          <div className="emotion-chips">
            {q.options.map((o) => {
              const on = !otherOpen[i] && picked[i] === o;
              return (
                <button key={o} type="button" className={on ? "emotion-chip selected" : "emotion-chip"} aria-pressed={on}
                  onClick={() => {
                    setOtherOpen({ ...otherOpen, [i]: false });
                    setPicked({ ...picked, [i]: on ? "" : o });
                  }}>
                  {on ? `✓ ${o}` : o}
                </button>
              );
            })}
            <button type="button" className={otherOpen[i] ? "emotion-chip selected" : "emotion-chip"} aria-pressed={!!otherOpen[i]}
              onClick={() => setOtherOpen({ ...otherOpen, [i]: !otherOpen[i] })}>
              Something else…
            </button>
          </div>
          {otherOpen[i] && (
            <input className="clarify-other" value={other[i] ?? ""} maxLength={160} autoFocus
              aria-label={`Your own answer: ${q.question}`} placeholder="In a few words…"
              onChange={(e) => setOther({ ...other, [i]: e.target.value })} />
          )}
        </fieldset>
      ))}
      <div className="row end" style={{ gap: 8 }}>
        <button type="button" className="secondary" onClick={props.onSkip} disabled={props.busy}>Skip</button>
        <button type="button" onClick={() => props.onContinue(answers)} disabled={props.busy || answers.length === 0}>
          {props.busy ? "Thinking it through…" : "Continue →"}
        </button>
      </div>
    </section>
  );
}
