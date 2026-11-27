export default function ReframeCard({ reframe, traps }: { reframe: string; traps?: string[] }) {
  return (
    <section className="card reframe">
      <h2>Another way to look at it</h2>
      <p className="reframe-text">{reframe}</p>
      {traps && traps.length > 0 && (
        <p className="muted small">
          Possible thinking patterns: {traps.map((t) => <span key={t} className="chip">{t}</span>)}
        </p>
      )}
    </section>
  );
}
