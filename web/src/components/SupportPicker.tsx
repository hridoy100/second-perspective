import { MODE_INFO, TONE_INFO, type Support, type SupportMode, type SupportTone } from "../types";

// DR2: the participant chooses what kind of help they want and how direct it should be, before the response.
// The choice can be changed afterwards from the follow-up box on the result page.
export default function SupportPicker({ value, onChange, imagined }: { value: Support; onChange: (s: Support) => void; imagined: boolean }) {
  return (
    <fieldset className="support-picker">
      <legend>
        {imagined ? "What kind of response would help you most?" : "What kind of response would help most right now?"}
        <span className="muted small"> You can change this later.</span>
      </legend>
      <div className="support-modes" role="radiogroup" aria-label="Kind of response">
        {(Object.keys(MODE_INFO) as SupportMode[]).map((m) => (
          <label key={m} className={value.mode === m ? "support-mode selected" : "support-mode"}>
            <input type="radio" name="support-mode" checked={value.mode === m} onChange={() => onChange({ ...value, mode: m })} />
            <span className="support-mode-label">{MODE_INFO[m].label}</span>
            <span className="support-mode-desc">{MODE_INFO[m].desc}</span>
          </label>
        ))}
      </div>
      <div className="support-tone">
        <span className="support-tone-title" id="support-tone-title">Tone</span>
        <div className="segmented" role="radiogroup" aria-labelledby="support-tone-title">
          {(Object.keys(TONE_INFO) as SupportTone[]).map((t) => (
            <label key={t} className={value.tone === t ? "segment selected" : "segment"} title={TONE_INFO[t].desc}>
              <input type="radio" name="support-tone" checked={value.tone === t} onChange={() => onChange({ ...value, tone: t })} />
              {TONE_INFO[t].label}
            </label>
          ))}
        </div>
        <span className="muted small">{TONE_INFO[value.tone].desc}</span>
      </div>
    </fieldset>
  );
}
