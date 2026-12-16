import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import RatingScale from "../components/RatingScale";
import LoadingTips from "../components/LoadingTips";
import WritingAssist, { newWritingTrack } from "../components/WritingAssist";
import SupportPicker from "../components/SupportPicker";
import { SHOW_SUPPORT_PICKER } from "../lib/features";
import ClarifyPanel from "../components/ClarifyPanel";
import { loadYouTubeApi } from "../components/ClipPlayer";
import { DataNote } from "../components/DataHandling";
import MicButton from "../components/MicButton";
import { Navigate, useNavigate } from "react-router-dom";
import { logEvent, requestClarify, requestReframe } from "../lib/api";
import {
  getPacing, getParticipant, markScenarioUsed, recordRoundEntry, setLastResult, setSupportPreference, SETTINGS_EVENT, showSeverity,
} from "../lib/session";
import { OWN_SCENARIO, SCENARIOS, scenarioById } from "../scenarios";
import { conditionFor, DEFAULT_SUPPORT, versionLabel, type Clarification, type ClarifyQuestion, type EmotionRating, type Support } from "../types";

// Ordered by how often the feeling comes up in the collected video transcripts (data/transcripts), so the chips
// match what the stories talk about: self-doubt, fear, worry and uncertainty about what's next lead by far.
const EMOTIONS = [
  "insecure", // "not good enough", self-doubt, imposter feelings
  "afraid",
  "anxious",
  "uncertain", // not knowing what comes next
  "lonely",
  "stressed",
  "discouraged",
  "shocked", // blindsided, didn't see it coming
  "hopeless",
  "sad",
  "rejected",
  "jealous", // comparing yourself with others
  "ashamed",
  "embarrassed",
  "frustrated",
  "angry",
];

export default function Write() {
  const p = getParticipant();
  // Step 1: pick a situation. Step 2: write the thought.
  const [scenario, setScenario] = useState<string | null>(null);
  // Picking a situation (or going back to the list) swaps the page without a route change: start it at the top too.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [scenario]);

  if (!p) return <Navigate to="/" replace />;

  return scenario ? (
    <WriteThought key={scenario} scenario={scenario} onBack={() => setScenario(null)} />
  ) : (
    <PickScenario
      used={p.used ?? []}
      onPick={(id) => {
        setScenario(id);
        logEvent(p.id, null, "scenario_pick", { scenario: id, round: p.round });
      }}
    />
  );
}

// Display groups for the picker (the scenario categories stay as they are in scenarios.ts).
const SCENARIO_GROUPS: { title: string; categories: string[] }[] = [
  { title: "Work & career", categories: ["Work & Career"] },
  { title: "School", categories: ["Academics"] },
  { title: "Higher studies", categories: ["Higher Studies"] },
  { title: "People & life", categories: ["Social", "Relationships", "Activities"] },
];

function PickScenario({ used, onPick }: { used: string[]; onPick: (id: string) => void }) {
  const p = getParticipant()!;
  return (
    <>
      <header className="page-head">
        <p className="step">Part {p.round} of 2 · {versionLabel(p.round)}</p>
        <h1>{p.round === 1 ? `Hi ${p.name.split(" ")[0]}, pick a situation` : "Pick a situation for Version B"}</h1>
      </header>
      <section className="card">
      <div className="scenario-groups">
        {SCENARIO_GROUPS.map((g) => (
          <section key={g.title} className="scenario-group" aria-label={g.title}>
            <h2>{g.title}</h2>
            <ul className="scenario-list">
              {SCENARIOS.filter((s) => g.categories.includes(s.category)).map((s) => (
                // A situation can be used again in Version B (e.g. to compare both versions on the same moment);
                // the tag only shows it was picked before.
                <li key={s.id}>
                  <button type="button" className="scenario-card" onClick={() => onPick(s.id)}>
                    <span className="scenario-top">
                      <span className="scenario-label">{s.label}</span>
                      {used.includes(s.id) && <span className="scenario-used">Used in A</span>}
                    </span>
                    <span className="scenario-teaser">{s.teaser}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <button type="button" className="scenario-card own" onClick={() => onPick(OWN_SCENARIO)}>
        <span className="own-plus" aria-hidden="true">+</span>
        <span>
          <span className="scenario-label">Something from my own life</span>
          <span className="scenario-teaser">Describe a real, everyday moment instead.</span>
        </span>
      </button>
      </section>
    </>
  );
}

function WriteThought({ scenario, onBack }: { scenario: string; onBack: () => void }) {
  const nav = useNavigate();
  const p = getParticipant()!;
  const preset = scenarioById(scenario);
  const imagined = !!preset; // wording changes from "do you" to "would you"
  const cond = conditionFor(p);
  const [situation, setSituation] = useState(preset?.vignette ?? "");
  const [thought, setThought] = useState("");
  const [selectedEmotions, setSelectedEmotions] = useState<string[]>([]);
  const [customEmotion, setCustomEmotion] = useState("");
  const [emotionSeverities, setEmotionSeverities] = useState<Record<string, number>>({});
  const [beliefBefore, setBeliefBefore] = useState<number>();
  // DR2: how the participant wants the tool to respond (starts from their last choice), and the optional quick
  // questions. `questions` is null until asked for the current text; [] means none were needed.
  // With the picker hidden, every round starts from the default instead of an earlier round's follow-up choice.
  const [support, setSupport] = useState<Support>(SHOW_SUPPORT_PICKER ? p.support ?? DEFAULT_SUPPORT : DEFAULT_SUPPORT);
  const [questions, setQuestions] = useState<ClarifyQuestion[] | null>(null);
  useEffect(() => {
    setQuestions(null);
  }, [situation, thought]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const writing = useRef(newWritingTrack());
  // Tones of the situation and thought, if spoken with Speak (latest recording of each).
  const voiceTones = useRef<Record<string, string>>({});
  const [severityView, setSeverityView] = useState(showSeverity);
  // The writing-suggestion group can be changed in Settings mid-session.
  const [help, setHelp] = useState(p.writingHelp ?? "off");
  const [pacing, setPacingState] = useState(getPacing);
  useEffect(() => {
    const sync = () => {
      setSeverityView(showSeverity());
      setPacingState(getPacing());
      setHelp(getParticipant()?.writingHelp ?? "off");
    };
    window.addEventListener(SETTINGS_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_EVENT, sync);
  }, []);

  function toggleEmotion(item: string) {
    setSelectedEmotions((cur) => (cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item]));
  }

  function addCustomEmotion() {
    const clean = customEmotion.trim().toLowerCase();
    if (!clean) return;
    if (!selectedEmotions.includes(clean)) {
      setSelectedEmotions((cur) => [...cur, clean]);
    }
    setCustomEmotion("");
  }

  function handleCustomKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      addCustomEmotion();
    }
  }

  function setSeverity(em: string, val: number) {
    setEmotionSeverities((cur) => ({ ...cur, [em]: val }));
  }

  const customList = selectedEmotions.filter((em) => !EMOTIONS.includes(em));

  function emotionWords() {
    const pendingCustom = customEmotion.trim().toLowerCase();
    const all = pendingCustom && !selectedEmotions.includes(pendingCustom) ? [...selectedEmotions, pendingCustom] : selectedEmotions;
    return all.join(", ");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!situation.trim() || !thought.trim() || !beliefBefore || busy) return;
    if (questions && questions.length > 0) return; // the quick questions are showing; their own buttons continue
    setBusy(true);
    setErr("");
    if (questions === null) {
      const asked = await requestClarify({
        participant_id: p.id, scenario, situation: situation.trim(), thought: thought.trim(), emotion: emotionWords() || undefined,
      });
      if (asked.length > 0) {
        setQuestions(asked);
        setBusy(false);
        logEvent(p.id, null, "clarify_shown", { count: asked.length, round: p.round });
        return;
      }
      setQuestions([]); // none needed for this text; a retry after an error goes straight to the response
    }
    await getResponse([]);
  }

  async function getResponse(clarifications: Clarification[]) {
    setBusy(true);
    setErr("");
    // With videos, load YouTube's player script while the response is written, so the clips start sooner.
    if (cond === "video") void loadYouTubeApi();
    setSupportPreference(support);

    const pendingCustom = customEmotion.trim().toLowerCase();
    const finalEmotions = pendingCustom && !selectedEmotions.includes(pendingCustom)
      ? [...selectedEmotions, pendingCustom]
      : selectedEmotions;

    const emotions: EmotionRating[] = finalEmotions.map((em) => ({
      emotion: em,
      intensity: emotionSeverities[em],
    }));

    const emotionSummary = emotions.map((e) => e.emotion).join(", ");
    const intensities = emotions.map((e) => e.intensity).filter((v): v is number => v !== undefined);
    const maxIntensity = intensities.length > 0 ? Math.max(...intensities) : undefined;

    try {
      const result = await requestReframe({
        participant_id: p.id,
        condition: cond,
        round: p.round,
        scenario,
        situation: situation.trim(),
        thought: thought.trim(),
        emotion: emotionSummary || undefined,
        emotions: emotions.length > 0 ? emotions : undefined,
        belief_before: beliefBefore,
        emotion_before: maxIntensity,
        writing: {
          pacing,
          shown: writing.current.shown,
          accepted: writing.current.accepted,
          severity_first: writing.current.severity_first,
          // Only if the last score is for the text they submitted.
          severity_final: writing.current.scoredText === thought ? writing.current.severity_final : null,
        },
        support,
        clarifications,
        voice_tones: Object.values(voiceTones.current),
      });
      if (preset) markScenarioUsed(scenario);
      const before = {
        emotion: emotionSummary,
        emotions: emotions.length > 0 ? emotions : undefined,
        belief_before: beliefBefore,
        emotion_before: maxIntensity,
      };
      recordRoundEntry({
        round: p.round,
        condition: cond,
        scenario,
        situation: situation.trim(),
        thought: thought.trim(),
        before,
        reframe: result.reframe,
        suggestedTraps: result.analysis?.thinking_traps,
        segmentsShown: result.storyline?.length
          ? result.storyline.map((m) => ({ id: m.segment_id, title: `${m.label}: ${m.title} (${m.start_seconds}-${m.end_seconds}s)`, why: m.why }))
          : result.segments?.map((s) => ({ id: s.id, title: s.title, why: s.why })),
        support,
        clarifications,
        createdAt: new Date().toISOString(),
      });
      setLastResult({ scenario, situation: situation.trim(), thought: thought.trim(), round: p.round, before, result });
      nav("/result");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="write-split">
      <section className="card write-situation">
        <div className="step-bar">
          <p className="step">Part {p.round} of 2 · {versionLabel(p.round)}</p>
        </div>
        <button type="button" className="link back" onClick={onBack} disabled={busy}>
          ← Choose a different situation
        </button>

        {preset ? (
          <>
            <h1>{preset.label}</h1>
            <p className="muted">Imagine this happening to you:</p>
            <blockquote className="vignette">{preset.vignette}</blockquote>
          </>
        ) : (
          <>
            <h1>Describe what happened</h1>
            {/* A div, not a label: a button inside a label would be pressed by clicking the label text. */}
            <div className="field" style={{ marginBottom: 0 }}>
              <div className="label-row">
                <label htmlFor="situation-input">The situation</label>
                <MicButton participantId={p.id} field="situation" disabled={busy}
                  onTone={(id) => id && (voiceTones.current.situation = id)}
                  onText={(t) => setSituation((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t))} />
              </div>
              <textarea
                id="situation-input"
                rows={3}
                maxLength={2000}
                value={situation}
                onChange={(e) => setSituation(e.target.value)}
                placeholder="e.g. I applied for an internship I really wanted and got a rejection email today."
                required
              />
            </div>
          </>
        )}
      </section>

      <section className="card write-thought">
        <h2>Your thought &amp; feelings</h2>
        <div className="field">
          <div className="label-row">
            <label htmlFor="thought-input">
              {imagined ? "If this happened to you, what thought would go through your mind?" : "What thought went through your mind?"}
            </label>
            <MicButton participantId={p.id} field="thought" disabled={busy}
              onTone={(id) => id && (voiceTones.current.thought = id)}
              onText={(t) => setThought((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t))} />
          </div>
          <span className="muted small hint-line" id="thought-hint">
            Unfiltered is fine, even if it feels harsh. You can type or speak.
          </span>
          <textarea
            id="thought-input"
            aria-describedby="thought-hint"
            rows={3}
            maxLength={1000}
            value={thought}
            onChange={(e) => setThought(e.target.value)}
            placeholder={`e.g. ${preset?.exampleThought ?? "One rejection means I will never succeed."}`}
            required
          />
        </div>
        <WritingAssist
          key={help}
          participantId={p.id}
          situation={situation}
          text={thought}
          help={help}
          showSeverity={severityView}
          pacing={pacing}
          track={writing.current}
          onApply={setThought}
        />

        <RatingScale
          label={imagined ? "How strongly would you believe this thought right now?" : "How strongly do you believe this thought right now?"}
          low="1 · Not at all"
          high="10 · Completely"
          max={10}
          value={beliefBefore}
          onChange={setBeliefBefore}
        />

        <div className="field">
          <label htmlFor="emotion-input" style={{ display: "block", fontWeight: 600, marginBottom: 4 }}>
            {imagined ? "What emotion would this thought bring up?" : "What emotion does this thought bring up?"}{" "}
            <span className="muted small" style={{ fontWeight: 400 }}>(optional)</span>
          </label>
          <div className="emotion-chips" role="group" aria-label="Common emotions (multi-select)">
            {EMOTIONS.map((item) => {
              const active = selectedEmotions.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  className={active ? "emotion-chip selected" : "emotion-chip"}
                  aria-pressed={active}
                  onClick={() => toggleEmotion(item)}
                >
                  {active ? `✓ ${item}` : item}
                </button>
              );
            })}
            {customList.map((item) => (
              <button
                key={item}
                type="button"
                className="emotion-chip selected"
                aria-pressed={true}
                onClick={() => toggleEmotion(item)}
                title="Click to remove"
              >
                ✓ {item} ×
              </button>
            ))}
          </div>

          <div className="custom-emotion-row">
            <input
              id="emotion-input"
              value={customEmotion}
              maxLength={40}
              onChange={(e) => setCustomEmotion(e.target.value)}
              onKeyDown={handleCustomKeyDown}
              placeholder="Add another emotion word (e.g. overwhelmed)…"
              autoComplete="off"
            />
            <button
              type="button"
              className="secondary btn-sm"
              disabled={!customEmotion.trim()}
              onClick={addCustomEmotion}
            >
              + Add
            </button>
          </div>
        </div>

        {selectedEmotions.length > 0 && (
          <div className="emotion-severity-list">
            {selectedEmotions.map((em) => (
              <div key={em} className="emotion-severity-item">
                <RatingScale
                  label={
                    imagined
                      ? `How strong would “${em}” feel?`
                      : `How strong is “${em}” right now?`
                  }
                  low="1 · Very mild"
                  high="10 · Overwhelming"
                  max={10}
                  value={emotionSeverities[em]}
                  onChange={(v) => setSeverity(em, v)}
                />
              </div>
            ))}
          </div>
        )}

        {SHOW_SUPPORT_PICKER && <SupportPicker value={support} onChange={setSupport} imagined={imagined} />}

        {questions && questions.length > 0 && (
          <ClarifyPanel
            questions={questions}
            busy={busy}
            onContinue={(answers) => {
              logEvent(p.id, null, "clarify_answered", { answered: answers.length, of: questions.length });
              getResponse(answers);
            }}
            onSkip={() => {
              logEvent(p.id, null, "clarify_skipped", { of: questions.length });
              getResponse([]);
            }}
          />
        )}

        <DataNote onOpen={() => logEvent(p.id, null, "data_notice_open", { where: "write" })} />

        {err && <p className="error">{err}</p>}
        {!(questions && questions.length > 0) && (
          <div className="row end" style={{ marginTop: 16 }}>
            <button type="submit" disabled={busy || !situation.trim() || !thought.trim() || !beliefBefore}>
              {busy ? "Thinking it through…" : "Continue →"}
            </button>
          </div>
        )}
        {busy && <LoadingTips isVideo={cond === "video"} />}
      </section>
    </form>
  );
}
