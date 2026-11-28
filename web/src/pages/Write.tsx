import { useState, type FormEvent } from "react";
import RatingScale from "../components/RatingScale";
import LoadingTips from "../components/LoadingTips";
import { Navigate, useNavigate } from "react-router-dom";
import { logEvent, requestReframe } from "../lib/api";
import { getParticipant, setLastResult } from "../lib/session";
import { SCENARIOS } from "../scenarios";
import { conditionFor, versionLabel } from "../types";

const EMOTIONS = ["anxious", "sad", "ashamed", "embarrassed", "frustrated", "discouraged", "lonely", "angry", "hopeless", "stressed"];

export default function Write() {
  const nav = useNavigate();
  const p = getParticipant();
  const [situation, setSituation] = useState("");
  const [thought, setThought] = useState("");
  const [emotion, setEmotion] = useState("");
  const [beliefBefore, setBeliefBefore] = useState<number>();
  const [emotionBefore, setEmotionBefore] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (!p) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!situation.trim() || !thought.trim() || !beliefBefore || !p) return;
    setBusy(true);
    setErr("");
    try {
      const result = await requestReframe({
        participant_id: p.id,
        condition: conditionFor(p),
        round: p.round,
        situation: situation.trim(),
        thought: thought.trim(),
        emotion: emotion.trim() || undefined,
        belief_before: beliefBefore,
        emotion_before: emotion.trim() ? emotionBefore : undefined,
      });
      const before = { emotion: emotion.trim(), belief_before: beliefBefore, emotion_before: emotionBefore };
      setLastResult({ situation: situation.trim(), thought: thought.trim(), round: p.round, before, result });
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

      <RatingScale
        label="How strongly do you believe this thought right now?"
        hint="Required"
        low="Not at all" high="Completely"
        max={10}
        value={beliefBefore}
        onChange={setBeliefBefore}
      />

      <label className="field">
        <span>What emotion does this thought bring up? <span className="muted small">(optional)</span></span>
        <input
          value={emotion}
          maxLength={60}
          onChange={(e) => setEmotion(e.target.value)}
          placeholder="e.g. anxious, ashamed, discouraged"
          list="emotion-options"
          autoComplete="off"
        />
        <datalist id="emotion-options">
          {EMOTIONS.map((e) => <option key={e} value={e} />)}
        </datalist>
      </label>
      {emotion.trim() && (
        <RatingScale
          label={`How strong is that feeling (${emotion.trim()})?`}
          low="Very mild" high="Overwhelming"
          max={10}
          value={emotionBefore}
          onChange={setEmotionBefore}
        />
      )}

      {err && <p className="error">{err}</p>}
      <button type="submit" disabled={busy || !situation.trim() || !thought.trim() || !beliefBefore}>
        {busy ? "Thinking it through…" : "Help me see it differently"}
      </button>
      {busy && <LoadingTips />}
    </form>
  );
}
