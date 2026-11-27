type Props = { label: string; low: string; high: string; value?: number; onChange: (v: number) => void };

export default function RatingScale({ label, low, high, value, onChange }: Props) {
  return (
    <fieldset className="rating">
      <legend>{label}</legend>
      <div className="scale">
        <span className="muted small">{low}</span>
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <label key={n} className={value === n ? "dot selected" : "dot"}>
            <input type="radio" name={label} value={n} checked={value === n} onChange={() => onChange(n)} />
            {n}
          </label>
        ))}
        <span className="muted small">{high}</span>
      </div>
    </fieldset>
  );
}
