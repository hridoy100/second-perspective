// Small form controls shared by the end-of-session questionnaires.

export function TextQ(props: { label: string; value?: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <textarea
        rows={props.rows ?? 3}
        maxLength={4000}
        value={props.value ?? ""}
        placeholder={props.placeholder ?? "Write your thoughts here…"}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

export function ChoiceQ(props: { label: string; name: string; options: string[]; value?: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="choice">
      <legend>{props.label}</legend>
      <div className="choice-grid">
        {props.options.map((o) => {
          const selected = props.value === o;
          return (
            <label key={o} className={selected ? "choice-pill selected" : "choice-pill"}>
              <input type="radio" name={props.name} checked={selected} onChange={() => props.onChange(o)} />
              <span>{o}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function MultiQ(props: { label: string; options: string[]; value?: string[]; onChange: (v: string[]) => void }) {
  const v = props.value ?? [];
  return (
    <fieldset className="choice">
      <legend>{props.label}</legend>
      <div className="choice-grid">
        {props.options.map((o) => {
          const selected = v.includes(o);
          return (
            <label key={o} className={selected ? "choice-pill selected" : "choice-pill"}>
              <input
                type="checkbox"
                checked={selected}
                onChange={(e) => props.onChange(e.target.checked ? [...v, o] : v.filter((x) => x !== o))}
              />
              <span>{o}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
