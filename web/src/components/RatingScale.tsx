type Props = {
  label: string;
  low: string;
  high: string;
  value?: number;
  onChange: (v: number) => void;
  max?: number; // scale is 1..max (default 7)
  hint?: string;
};

export default function RatingScale({ label, low, high, value, onChange, max = 7, hint }: Props) {
  return (
    <fieldset className="rating">
      <legend>{label}</legend>
      {hint && <p className="muted small hint">{hint}</p>}
      <div className="scale">
        <span className="muted small">{low}</span>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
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
