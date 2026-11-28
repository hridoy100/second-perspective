import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import ReframeCard from "../components/ReframeCard";
import StoryCard from "../components/StoryCard";
import RatingScale from "../components/RatingScale";
import CrisisNotice from "../components/CrisisNotice";
import { sendFeedback } from "../lib/api";
import { advanceRound, getLastResult, getParticipant, setLastResult } from "../lib/session";
import { versionLabel, type Ratings } from "../types";

export default function Result() {
  const nav = useNavigate();
  const p = getParticipant();
  const stored = getLastResult();
  const [ratings, setRatings] = useState<Ratings>({});
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (!p) return <Navigate to="/" replace />;
  if (!stored) return <Navigate to="/write" replace />;
  const { situation, thought, round, result } = stored;
  const before = stored.before ?? { emotion: "" };
  const segments = result.segments ?? [];
  const isVideo = result.condition === "video";

  async function submitFeedback() {
    if (!p) return;
    setBusy(true);
    setErr("");
    try {
      await sendFeedback(p.id, result.entry_id, ratings);
      setSent(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your ratings.");
    } finally {
      setBusy(false);
    }
  }

  const next = (path: string) => {
    setLastResult(null);
    nav(path);
  };
  const continueStudy = () => {
    if (round === 1) {
      advanceRound();
      next("/write");
    } else {
      next("/compare");
    }
  };

  return (
    <>
      <p className="step">Part {round} of 2 · <strong>{versionLabel(round)}</strong></p>
      <section className="card you-wrote">
        <p className="muted small">You wrote</p>
        <p>{situation}</p>
        <p className="thought">“{thought}”</p>
      </section>

      {result.crisis ? (
        <CrisisNotice />
      ) : (
        <>
          <ReframeCard reframe={result.reframe ?? ""} traps={result.analysis?.thinking_traps} />

          {isVideo && (
            <section className="stories">
              <h2>Stories from people who faced something similar</h2>
              {segments.length > 0 ? (
                <>
                  <p className="muted small">
                    These are real people's experiences. They may not match yours exactly. Take what's useful and leave the rest.
                  </p>
                  {segments.map((s) => (
                    <StoryCard key={s.id} segment={s} participantId={p.id} entryId={result.entry_id} />
                  ))}
                </>
              ) : (
                <p className="muted">We couldn't find a story that closely matches this situation yet.</p>
              )}
            </section>
          )}

          <section className="card">
            <h2>Quick feedback</h2>
            {sent ? (
              <p>Thanks, your ratings were saved.</p>
            ) : (
              <>
                <RatingScale
                  label="Now, how strongly do you believe your original thought?"
                  hint={before.belief_before ? `Before the response you said ${before.belief_before} out of 10.` : undefined}
                  low="Not at all" high="Completely"
                  max={10}
                  value={ratings.belief_after}
                  onChange={(v) => setRatings({ ...ratings, belief_after: v })}
                />
                {before.emotion && (
                  <RatingScale
                    label={`How strong is the feeling (${before.emotion}) now?`}
                    hint={before.emotion_before ? `Before: ${before.emotion_before} out of 10.` : undefined}
                    low="Very mild" high="Overwhelming"
                    max={10}
                    value={ratings.emotion_after}
                    onChange={(v) => setRatings({ ...ratings, emotion_after: v })}
                  />
                )}
                <RatingScale
                  label="How relevant was this response to your situation?"
                  low="Not at all" high="Very"
                  value={ratings.relevance} onChange={(v) => setRatings({ ...ratings, relevance: v })}
                />
                <RatingScale
                  label="How helpful was it?"
                  low="Not at all" high="Very"
                  value={ratings.helpfulness} onChange={(v) => setRatings({ ...ratings, helpfulness: v })}
                />
                <RatingScale
                  label={isVideo ? "How much did you trust the reframe and the stories?" : "How much did you trust the reframe?"}
                  low="Not at all" high="Completely"
                  value={ratings.trust} onChange={(v) => setRatings({ ...ratings, trust: v })}
                />
                <RatingScale
                  label="How easy was this to use?"
                  low="Very hard" high="Very easy"
                  value={ratings.ease} onChange={(v) => setRatings({ ...ratings, ease: v })}
                />
                <label className="field">
                  <span>Anything else? (optional)</span>
                  <textarea rows={3} maxLength={4000} value={ratings.comment ?? ""} onChange={(e) => setRatings({ ...ratings, comment: e.target.value })} />
                </label>
                {err && <p className="error">{err}</p>}
                <button onClick={submitFeedback} disabled={busy}>{busy ? "Saving…" : "Save feedback"}</button>
              </>
            )}
          </section>
        </>
      )}

      <div className="row end">
        <button className="secondary" onClick={() => next("/write")}>Try another situation in {versionLabel(round)}</button>
        <button onClick={continueStudy}>
          {round === 1 ? "Continue to Version B →" : "Continue to final questions →"}
        </button>
      </div>
    </>
  );
}
