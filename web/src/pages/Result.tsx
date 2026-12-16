import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import ReframeCard from "../components/ReframeCard";
import StoryShift from "../components/StoryShift";
import { SHOW_STORY_SHIFT } from "../lib/features";
import StoryCard from "../components/StoryCard";
import Storyline from "../components/Storyline";
import OtherVideos from "../components/OtherVideos";
import RatingScale from "../components/RatingScale";
import CrisisNotice from "../components/CrisisNotice";
import YourTurn, { type YourTurnOutcome } from "../components/YourTurn";
import FollowUp from "../components/FollowUp";
import { scenarioById } from "../scenarios";
import { logEvent, sendFeedback } from "../lib/api";
import { advanceRound, getLastResult, getParticipant, getSessionLog, setLastResult, updateLastRoundRatings } from "../lib/session";
import { DEFAULT_SUPPORT, versionLabel, type EmotionRating, type Ratings, type Support } from "../types";

export default function Result() {
  const nav = useNavigate();
  const p = getParticipant();
  const stored = getLastResult();
  const [ratings, setRatings] = useState<Ratings>({});
  const [afterByEmotion, setAfterByEmotion] = useState<Record<string, number>>({});
  const [sent, setSent] = useState(false);
  const [turn, setTurn] = useState<YourTurnOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // The style this response was written in (saved with the round), then whatever the participant switches to.
  const [support, setSupport] = useState<Support>(
    () => getSessionLog().rounds.slice(-1)[0]?.support ?? getParticipant()?.support ?? DEFAULT_SUPPORT,
  );
  const [written] = useState(support); // the card always names the style its text was written in
  const [nextShown, setNextShown] = useState(() => support.mode === "plan");
  const [storiesHidden, setStoriesHidden] = useState(false);

  if (!p) return <Navigate to="/" replace />;
  if (!stored) return <Navigate to="/write" replace />;
  const { situation, thought, round, result } = stored;
  const before = stored.before ?? { emotion: "" };
  const beforeEmotions: EmotionRating[] = before.emotions?.length
    ? before.emotions
    : before.emotion
      ? [{ emotion: before.emotion, intensity: before.emotion_before }]
      : [];
  const segments = result.segments ?? [];
  // The storyline replaces the clip cards; the cards remain only as the fallback when no storyline could be built.
  const storyline = result.storyline ?? [];
  const hasStories = storyline.length > 0 || segments.length > 0;
  const isVideo = result.condition === "video";
  const preset = scenarioById(stored.scenario);

  function setEmotionAfterVal(em: string, val: number) {
    const nextMap = { ...afterByEmotion, [em]: val };
    setAfterByEmotion(nextMap);
    const list: EmotionRating[] = beforeEmotions.map((item) => ({
      emotion: item.emotion,
      intensity: nextMap[item.emotion],
    }));
    const vals = list.map((x) => x.intensity).filter((v): v is number => v !== undefined);
    const maxAfter = vals.length ? Math.max(...vals) : undefined;
    setRatings((r) => ({ ...r, emotion_after: maxAfter, emotions_after: list }));
  }

  async function submitFeedback() {
    if (!p) return;
    setBusy(true);
    setErr("");
    try {
      await sendFeedback(p.id, result.entry_id, ratings);
      updateLastRoundRatings(ratings);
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

  const readyToContinue = result.crisis || sent;

  return (
    <>
      <div className="step-bar">
        <p className="step">Part {round} of 2 · {versionLabel(round)}</p>
      </div>

      {result.crisis ? (
        <>
          <section className="card you-wrote">
            <p className="muted small" style={{ marginBottom: 4 }}>
              {preset ? `Scenario: ${preset.label}` : "What you shared"}
            </p>
            <p>{situation}</p>
            <p className="thought">“{thought}”</p>
          </section>
          <CrisisNotice />
        </>
      ) : (
        <>
          <div className="two-col-weighted">
            <section className="card you-wrote">
              <p className="muted small" style={{ marginBottom: 6 }}>
                {preset ? `Scenario · ${preset.label}` : "What you shared"}
              </p>
              {!preset && <p className="small muted">{situation}</p>}
              <p className="muted small" style={{ marginTop: 12, marginBottom: 4 }}>Your original thought</p>
              <p className="thought">“{thought}”</p>
              <div className="baseline-row">
                {before.belief_before !== undefined && (
                  <span className="baseline-pill">Belief before: <strong>{before.belief_before}/10</strong></span>
                )}
                {beforeEmotions.map((em) => (
                  <span key={em.emotion} className="baseline-pill">
                    <span style={{ textTransform: "capitalize" }}>{em.emotion}</span>
                    {em.intensity !== undefined ? <>: <strong>{em.intensity}/10</strong></> : null}
                  </span>
                ))}
              </div>
            </section>

            {/* Thinking traps are shown as hints in the "Your turn" rewrite step. */}
            <ReframeCard
              reframe={result.reframe ?? ""}
              parts={result.analysis?.parts}
              support={written}
              showNext={nextShown}
              onRevealNext={() => {
                setNextShown(true);
                logEvent(p.id, result.entry_id, "next_step_reveal", { mode: support.mode });
              }}
            />
          </div>

          {SHOW_STORY_SHIFT && result.analysis?.story && (
            <StoryShift story={result.analysis.story} thought={thought} showNext={nextShown || !result.analysis.parts} />
          )}

          <FollowUp participantId={p.id} entryId={result.entry_id} support={support} onSupportChange={setSupport} />

          {isVideo && (
            <section style={{ marginBottom: 20 }}>
              <div className="section-intro row between">
                <h2>{storyline.length ? "Stories from people who've been there" : "Videos about something similar"}</h2>
                {hasStories && (
                  <button type="button" className="link" aria-expanded={!storiesHidden}
                    onClick={() => {
                      logEvent(p.id, result.entry_id, storiesHidden ? "stories_show" : "stories_hide");
                      setStoriesHidden(!storiesHidden);
                    }}>
                    {storiesHidden ? "Show video stories" : "Hide video stories"}
                  </button>
                )}
              </div>
              {storiesHidden ? (
                <div className="card"><p className="muted">Video stories are hidden. You can show them again any time.</p></div>
              ) : storyline.length > 0 ? (
                <Storyline moments={storyline} participantId={p.id} entryId={result.entry_id} />
              ) : segments.length > 0 ? (
                segments.map((s) => (
                  <StoryCard
                    key={s.id}
                    segment={s}
                    participantId={p.id}
                    entryId={result.entry_id}
                    userEmotions={beforeEmotions}
                  />
                ))
              ) : (
                <div className="card">
                  <p className="muted">We couldn't find a verified story that closely matches this situation yet.</p>
                </div>
              )}
              {!storiesHidden && result.ranking && result.ranking.length > 0 && (
                <OtherVideos ranking={result.ranking} participantId={p.id} entryId={result.entry_id} />
              )}
            </section>
          )}

          <YourTurn
            participantId={p.id}
            entryId={result.entry_id}
            thought={thought}
            traps={result.analysis?.thinking_traps ?? []}
            trapHints={result.analysis?.trap_hints ?? []}
            writingSuggestions={isVideo}
            onDone={setTurn}
          />

          {turn && (
            <section className="card">
              <h2>Quick check-in &amp; ratings</h2>
              {sent ? (
                <div className="feedback-saved" role="status">
                  <strong>Ratings saved.</strong>
                </div>
              ) : (
                <>
                  <RatingScale
                    label={preset ? "Now, how strongly would you believe your original thought?" : "Now, how strongly do you believe your original thought?"}
                    hint={before.belief_before ? `Before: ${before.belief_before}/10` : undefined}
                    low="1 · Not at all"
                    high="10 · Completely"
                    max={10}
                    value={ratings.belief_after}
                    onChange={(v) => setRatings({ ...ratings, belief_after: v })}
                  />

                  {turn.rewrite && (
                    <RatingScale
                      label="How strongly do you believe your own rewritten thought?"
                      low="1 · Not at all"
                      high="10 · Completely"
                      max={10}
                      value={ratings.belief_rewrite}
                      onChange={(v) => setRatings({ ...ratings, belief_rewrite: v })}
                    />
                  )}

                  {beforeEmotions.map((em) => (
                    <div key={em.emotion}>
                      <RatingScale
                        label={
                          preset
                            ? `Now, how strong would “${em.emotion}” feel?`
                            : `Now, how strong is “${em.emotion}”?`
                        }
                        hint={em.intensity !== undefined ? `Before: ${em.intensity}/10` : undefined}
                        low="1 · Very mild"
                        high="10 · Overwhelming"
                        max={10}
                        value={afterByEmotion[em.emotion]}
                        onChange={(v) => setEmotionAfterVal(em.emotion, v)}
                      />
                    </div>
                  ))}

                  <div className="rating-grid">
                    <RatingScale
                      label="How relevant was this response?"
                      low="1 · Not at all"
                      high="7 · Very relevant"
                      value={ratings.relevance}
                      onChange={(v) => setRatings({ ...ratings, relevance: v })}
                    />
                    <RatingScale
                      label="How helpful was it?"
                      low="1 · Not at all"
                      high="7 · Very helpful"
                      value={ratings.helpfulness}
                      onChange={(v) => setRatings({ ...ratings, helpfulness: v })}
                    />
                    <RatingScale
                      label={isVideo ? "How much did you trust the reframe and stories?" : "How much did you trust the reframe?"}
                      low="1 · Not at all"
                      high="7 · Completely"
                      value={ratings.trust}
                      onChange={(v) => setRatings({ ...ratings, trust: v })}
                    />
                    <RatingScale
                      label="How easy was this version to use?"
                      low="1 · Very hard"
                      high="7 · Very easy"
                      value={ratings.ease}
                      onChange={(v) => setRatings({ ...ratings, ease: v })}
                    />
                  </div>

                  <label className="field">
                    <span>Anything else about this version? <span className="muted small">(optional)</span></span>
                    <textarea
                      rows={2}
                      maxLength={4000}
                      value={ratings.comment ?? ""}
                      placeholder="What stood out, felt generic, or felt missing?"
                      onChange={(e) => setRatings({ ...ratings, comment: e.target.value })}
                    />
                  </label>
                  {err && <p className="error">{err}</p>}
                  <div className="row end">
                    <button type="button" onClick={submitFeedback} disabled={busy}>
                      {busy ? "Saving ratings…" : "Save ratings"}
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}

      <div className="row between" style={{ marginTop: 8 }}>
        <button type="button" className="secondary" onClick={() => next("/write")}>
          Try another situation in {versionLabel(round)}
        </button>
        <button type="button" className={readyToContinue ? "" : "secondary"} onClick={continueStudy}>
          {round === 1 ? "Continue to Version B →" : "Continue to comparison →"}
        </button>
      </div>
    </>
  );
}
