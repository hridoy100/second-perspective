import { TRAP_INFO } from "../thinkingTraps";

export default function ReframeCard({ reframe, traps }: { reframe: string; traps?: string[] }) {
  const known = (traps ?? []).map((t) => TRAP_INFO[t.toLowerCase()]).filter(Boolean);
  return (
    <section className="card reframe">
      <div className="reframe-head">
        <h2>Another way to look at it</h2>
        <span className="reframe-tag">Written by AI</span>
      </div>
      <p className="reframe-text">{reframe}</p>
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
