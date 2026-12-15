import { TRAP_INFO } from "../thinkingTraps";
import { MODE_INFO, TONE_INFO, type ReframeParts, type Support } from "../types";

// DR1: the response first acknowledges the setback and offers another view. The concrete next step is held back
// until the participant says they are ready, except when they asked for "A next step".
export default function ReframeCard(props: {
  reframe: string;
  parts?: ReframeParts;
  support?: Support;
  showNext?: boolean;
  onRevealNext?: () => void;
  traps?: string[];
}) {
  const { reframe, parts, support, showNext } = props;
  const known = (props.traps ?? []).map((t) => TRAP_INFO[t.toLowerCase()]).filter(Boolean);
  return (
    <section className="card reframe">
      <div className="reframe-head">
        <h2>{support?.mode === "listen" ? "What you're going through" : "Another way to look at it"}</h2>
        <span className="reframe-tag">Written by AI</span>
      </div>
      {support && (
        <p className="style-line small muted">
          You asked for: <strong>{MODE_INFO[support.mode].label}</strong> · <strong>{TONE_INFO[support.tone].label}</strong>.
          To change it, use the box below.
        </p>
      )}
      {parts ? (
        <>
          <p className="reframe-text">{parts.acknowledge}</p>
          <p className="reframe-text">{parts.perspective}</p>
          {parts.next_step && (showNext ? (
            <div className="next-step">
              <span className="next-step-label">A possible next step</span>
              <p>{parts.next_step}</p>
            </div>
          ) : (
            <div className="next-step-hold">
              <p className="small muted">
                {support?.mode === "listen"
                  ? "Take the time you need. When you're ready, I can suggest one small next step."
                  : "Take a moment with this first. When you're ready, I can suggest a small next step."}
              </p>
              <button type="button" className="secondary btn-sm" onClick={props.onRevealNext}>
                I'm ready for a next step
              </button>
            </div>
          ))}
        </>
      ) : (
        <p className="reframe-text">{reframe}</p>
      )}
      {known.length > 0 && (
        <details className="callout traps">
          <summary>
            <span className="callout-title">Possible thinking traps:</span>{" "}
            {known.map((t) => <span key={t.name} className="chip">{t.name}</span>)}
          </summary>
          <p className="small">
            Our minds often fall into common patterns called <strong>thinking traps</strong>. Noticing one can make a
            harsh thought easier to question. These are suggestions, so ignore any that don't fit.
          </p>
          <ul className="trap-list">
            {known.map((t) => (
              <li key={t.name}>
                <strong>{t.name}:</strong> {t.meaning} <span className="muted">e.g. “{t.example}”</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
