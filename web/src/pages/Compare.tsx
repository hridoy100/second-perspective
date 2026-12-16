import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import RatingScale from "../components/RatingScale";
import { ChoiceQ, TextQ } from "../components/Questions";
import { saveStudyResponse } from "../lib/api";
import { getParticipant, getSessionLog, recordStudySection } from "../lib/session";
import { SHOW_DIARY } from "../lib/features";

type Answers = {
  preferred?: string;
  preferred_why?: string;
  relatable?: string;
  explanation_convincing?: number;
  explanation_improve?: string;
  clip_length?: string;
  controls?: string[];
  inappropriate?: string;
  rewrite_feedback_useful?: number;
  rewrite_experience?: string;
  // Milestone 3: the response controls, data notice, uses and shortcomings.
  support_useful?: number;
  conversation_helpful?: number;
  helped_most?: string; // the written reframe, the AI conversation, or the real people's video stories // only asked of participants who sent a follow-up or started a voice chat
  controls_experience?: string;
  data_clear?: number;
  // No longer asked (since 2026-12-16; uses and shortcomings moved to the usability page after each version);
  // kept so earlier answers still type-check.
  applications?: string;
  shortcomings?: string;
  voice_experience?: string;
  other?: string; // asked here only while the diary page (which also asks it) is set aside
};

export default function Compare() {
  const nav = useNavigate();
  const p = getParticipant();
  const [a, setA] = useState<Answers>({});
  // Asked only of those who used the conversation: typed or dictated follow-ups, or the voice chat.
  const [talked] = useState(() => getSessionLog().events.some((e) => e.type === "followup_send" || e.type === "voice_start"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!p) return <Navigate to="/" replace />;

  // Name the versions by content so participants remember which was which.
  const textV = p.order === "text-first" ? "A" : "B";
  const videoV = textV === "A" ? "B" : "A";
  const set = (patch: Answers) => setA({ ...a, ...patch });

  // Kept short: the head-to-head preference (only askable once both versions are seen), plus one or two questions
  // per design requirement. Usability and shortcomings are asked after each version (Usability.tsx).
  const answeredCount = [
    a.preferred,
    a.preferred_why?.trim(),
    a.helped_most,
    a.relatable?.trim(),
    a.clip_length,
    a.explanation_convincing,
    a.support_useful,
    ...(talked ? [a.conversation_helpful] : []),
    a.data_clear,
    ...(SHOW_DIARY ? [] : [a.other?.trim()]),
  ].filter(Boolean).length;
  const questionCount = (SHOW_DIARY ? 8 : 9) + (talked ? 1 : 0);

  async function submit() {
    if (!p) return;
    setBusy(true);
    setErr("");
    try {
      const payload = { ...a, order: p.order };
      await saveStudyResponse(p.id, "comparison", payload);
      recordStudySection("comparison", payload);
      nav(SHOW_DIARY ? "/diary" : "/done");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your answers.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-head">
        <div className="step-bar">
          <p className="step">{SHOW_DIARY ? "Final questions · 1 of 2" : "Final questions"}</p>
          <span className="step-pill">{answeredCount} of {questionCount} answered · All optional</span>
        </div>
        <h1>Comparing the two versions</h1>
        <p className="lead">
          <strong>Version {textV}</strong> showed only a written reframe. <strong>Version {videoV}</strong> also included
          short video clips.
        </p>
      </header>

      <section className="card">
        <h2>1. Overall preference</h2>
        <div className="two-col" style={{ marginTop: 12 }}>
          <ChoiceQ
            label="Which version would you rather use?"
            name="preferred"
            options={[
              ...[`Version ${textV} (written reframe only)`, `Version ${videoV} (with video stories)`].sort(),
              "No preference",
            ]}
            value={a.preferred}
            onChange={(v) => set({ preferred: v })}
          />
          <TextQ label="Why?" value={a.preferred_why} onChange={(v) => set({ preferred_why: v })} rows={4} />
        </div>
        <div className="two-col" style={{ marginTop: 12 }}>
          <ChoiceQ
            label="Which part helped you most?"
            name="helped_most"
            options={[
              "The written reframe",
              "Talking it through with the AI",
              "Real people's video stories",
              "About the same",
            ]}
            value={a.helped_most}
            onChange={(v) => set({ helped_most: v })}
          />
          {talked && (
            <RatingScale
              label="How was talking it through with the AI?"
              low="1 · Not helpful"
              high="7 · Very helpful"
              value={a.conversation_helpful}
              onChange={(v) => set({ conversation_helpful: v })}
            />
          )}
        </div>
      </section>

      <section className="card">
        <h2>2. Video stories</h2>
        <TextQ
          label="What made a video story feel relatable to you, or not relatable?"
          value={a.relatable}
          onChange={(v) => set({ relatable: v })}
          rows={2}
        />
        <div className="two-col" style={{ marginTop: 12 }}>
          <ChoiceQ
            label="How long should a video story be?"
            name="clip_length"
            options={["Under 30 seconds", "30–60 seconds", "1–2 minutes", "2–5 minutes", "Longer is fine"]}
            value={a.clip_length}
            onChange={(v) => set({ clip_length: v })}
          />
          <RatingScale
            label="How convincing were the notes on why each story was chosen and how it differs from your situation?"
            low="1 · Not at all"
            high="7 · Very convincing"
            value={a.explanation_convincing}
            onChange={(v) => set({ explanation_convincing: v })}
          />
        </div>
      </section>

      <section className="card">
        <h2>3. Response choices &amp; your data</h2>
        <div className="two-col" style={{ marginTop: 12 }}>
          <RatingScale
            label="How useful was being able to change how it responded (gentler, more direct, or just listening)?"
            low="1 · Not at all"
            high="7 · Very useful"
            value={a.support_useful}
            onChange={(v) => set({ support_useful: v })}
          />
          <RatingScale
            label="How clear was the explanation of how your data is handled?"
            low="1 · Not clear"
            high="7 · Very clear"
            value={a.data_clear}
            onChange={(v) => set({ data_clear: v })}
          />
        </div>
      </section>

      {!SHOW_DIARY && (
        <section className="card">
          <h2>4. Anything else</h2>
          <TextQ
            label="Anything else you'd like to tell us about the prototype?"
            value={a.other}
            onChange={(v) => set({ other: v })}
            rows={2}
          />
        </section>
      )}

      {err && <p className="error">{err}</p>}
      <div className="row end">
        <button type="button" onClick={submit} disabled={busy}>
          {busy ? "Saving…" : SHOW_DIARY ? "Next: Future idea →" : "Finish study →"}
        </button>
      </div>
    </>
  );
}
