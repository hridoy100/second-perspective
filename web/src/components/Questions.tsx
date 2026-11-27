// Small form controls shared by the end-of-session questionnaires.

export function TextQ(props: { label: string; value?: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <textarea rows={props.rows ?? 3} maxLength={4000} value={props.value ?? ""} onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}

export function ChoiceQ(props: { label: string; name: string; options: string[]; value?: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="choice">
      <legend>{props.label}</legend>
      {props.options.map((o) => (
        <label key={o} className="check">
          <input type="radio" name={props.name} checked={props.value === o} onChange={() => props.onChange(o)} /> {o}
        </label>
      ))}
    </fieldset>
  );
}

export function MultiQ(props: { label: string; options: string[]; value?: string[]; onChange: (v: string[]) => void }) {
  const v = props.value ?? [];
  return (
    <fieldset className="choice">
      <legend>{props.label}</legend>
      {props.options.map((o) => (
        <label key={o} className="check">
          <input
            type="checkbox"
            checked={v.includes(o)}
            onChange={(e) => props.onChange(e.target.checked ? [...v, o] : v.filter((x) => x !== o))}
          />{" "}
          {o}
        </label>
      ))}
    </fieldset>
  );
}
