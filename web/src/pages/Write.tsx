import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { logEvent, requestReframe } from "../lib/api";
import { getParticipant, setLastResult } from "../lib/session";
import { SCENARIOS } from "../scenarios";
import { conditionFor, versionLabel } from "../types";

export default function Write() {
  const nav = useNavigate();
  const p = getParticipant();
  const [situation, setSituation] = useState("");
  const [thought, setThought] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (!p) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!situation.trim() || !thought.trim() || !p) return;
    setBusy(true);
    setErr("");
    try {
      const result = await requestReframe({
        participant_id: p.id,
        condition: conditionFor(p),
        round: p.round,
        situation: situation.trim(),
        thought: thought.trim(),
      });
      setLastResult({ situation: situation.trim(), thought: thought.trim(), round: p.round, result });
      nav("/result");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <p className="step">Part {p.round} of 2 · <strong>{versionLabel(p.round)}</strong></p>
      <h1>{p.round === 1 ? `Hi ${p.name.split(" ")[0]}, what happened?` : "Now try the other version"}</h1>
      {p.round === 2 && (
        <p className="muted">You can use the same situation as before or a different one.</p>
      )}

      <div className="examples">
        <span className="muted small">Use an example situation if you prefer:</span>
        <div className="chips">
          {SCENARIOS.map((s) => (
            <button
              type="button"
              key={s.label}
              className="chip-btn"
              onClick={() => {
                setSituation(s.situation);
                setThought(s.thought);
                logEvent(p.id, null, "scenario_pick", { label: s.label });
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <label className="field">
        <span>Describe the situation</span>
        <textarea
          rows={4}
          maxLength={2000}
          value={situation}
          onChange={(e) => setSituation(e.target.value)}
          placeholder="e.g. I applied for an internship I really wanted and got a rejection email today."
          required
        />
      </label>

      <label className="field">
        <span>What thought went through your mind?</span>
        <textarea
          rows={2}
          maxLength={1000}
          value={thought}
          onChange={(e) => setThought(e.target.value)}
          placeholder="e.g. One rejection means I will never succeed."
          required
        />
      </label>

      {err && <p className="error">{err}</p>}
      <button type="submit" disabled={busy || !situation.trim() || !thought.trim()}>
        {busy ? "Thinking it through…" : "Help me see it differently"}
      </button>
      {busy && <p className="muted small">This can take 5–20 seconds.</p>}
    </form>
  );
}
