import { useState } from "react";
import { anonymizeTexts, logEvent, saveStudyResponse } from "../lib/api";
import type { SessionRoundRecord } from "../lib/session";

// DR4: nothing leaves the research team unless the participant makes an explicit choice. They can keep a copy on
// their own device, and decide whether their reflections may be quoted after identifying details are removed.
type Choice = "" | "private" | "quote";

export default function ShareReflections({ participantId, rounds }: { participantId?: string; rounds: SessionRoundRecord[] }) {
  const items = rounds.filter((r) => r.rewrite).map((r) => ({ thought: r.thought, rewrite: r.rewrite! }));
  const [choice, setChoice] = useState<Choice>("");
  const [drafts, setDrafts] = useState<string[] | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<Choice>("");

  if (items.length === 0) return null;
  const originals = items.flatMap((x) => [x.thought, x.rewrite]);

  function download() {
    const text = items.map((x, i) => `Reflection ${i + 1}\nOriginal thought: ${x.thought}\nMy rewrite: ${x.rewrite}\n`).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "my-reflections.txt";
    a.click();
    URL.revokeObjectURL(url);
    logEvent(participantId, null, "reflections_download");
  }

  async function prepare() {
    if (!participantId) return;
    setBusy(true);
    setErr("");
    try {
      setDrafts(await anonymizeTexts(participantId, originals));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not prepare an anonymized version.");
      setDrafts(originals); // they can still remove details by hand
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!participantId || !choice) return;
    setBusy(true);
    setErr("");
    try {
      const answers = choice === "quote"
        ? { consent: true, texts: drafts, changed: drafts?.map((d, i) => d !== originals[i]) }
        : { consent: false };
      await saveStudyResponse(participantId, "sharing", answers);
      setSaved(choice);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your choice.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="share" aria-labelledby="share-title">
      <h2 id="share-title">Your reflections</h2>
      {items.map((x, i) => (
        <div key={i} className="takeaway-card">
          <p className="muted small" style={{ marginBottom: 4 }}>Original: “{x.thought}”</p>
          <p className="rewrite-final">“{x.rewrite}”</p>
        </div>
      ))}
      <div className="row" style={{ margin: "10px 0 18px" }}>
        <button type="button" className="secondary btn-sm" onClick={download}>Save a copy to this device</button>
        <span className="small muted">Downloads a text file. Nothing is sent anywhere.</span>
      </div>

      {saved ? (
        <div className="feedback-saved" role="status">
          <strong>Choice saved.</strong>{" "}
          {saved === "quote" ? "Thank you. Only the anonymized text you approved may be quoted." : "Your reflections stay with the research team."}
        </div>
      ) : (
        <fieldset className="choice">
          <legend>May we quote your reflections in our course report?</legend>
          <div className="choice-grid">
            <label className={choice === "private" ? "choice-pill selected" : "choice-pill"}>
              <input type="radio" name="share" checked={choice === "private"} onChange={() => setChoice("private")} />
              <span>No, keep them with the research team only</span>
            </label>
            <label className={choice === "quote" ? "choice-pill selected" : "choice-pill"}>
              <input type="radio" name="share" checked={choice === "quote"} onChange={() => setChoice("quote")} />
              <span>Yes, after removing identifying details</span>
            </label>
          </div>

          {choice === "quote" && !drafts && (
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="secondary" onClick={prepare} disabled={busy}>
                {busy ? "Removing details…" : "Prepare an anonymized version"}
              </button>
              <span className="small muted">The AI removes names, places and other details. You review it before anything is saved.</span>
            </div>
          )}

          {choice === "quote" && drafts && (
            <div className="share-review">
              <p className="small">Check the text below and edit anything that could still identify you or someone else.</p>
              {drafts.map((d, i) => (
                <label key={i} className="field">
                  <span className="small muted">{i % 2 === 0 ? "Original thought" : "Your rewrite"}</span>
                  <textarea rows={2} maxLength={1000} value={d}
                    onChange={(e) => setDrafts(drafts.map((x, j) => (j === i ? e.target.value : x)))} />
                </label>
              ))}
              <label className="check">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>I agree that the text above may be quoted, without my name, in the course report.</span>
              </label>
            </div>
          )}

          {err && <p className="error">{err}</p>}
          {choice && (
            <div className="row end" style={{ marginTop: 12 }}>
              <button type="button" onClick={save}
                disabled={busy || (choice === "quote" && (!drafts || !agree || drafts.some((d) => !d.trim())))}>
                {choice === "quote" ? "Share the anonymized text" : "Save my choice"}
              </button>
            </div>
          )}
        </fieldset>
      )}
    </section>
  );
}
