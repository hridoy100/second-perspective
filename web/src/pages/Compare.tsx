import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import RatingScale from "../components/RatingScale";
import { ChoiceQ, MultiQ, TextQ } from "../components/Questions";
import { saveStudyResponse } from "../lib/api";
import { getParticipant, recordStudySection } from "../lib/session";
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
  other?: string; // asked here only while the diary page (which also asks it) is set aside
};

export default function Compare() {
  const nav = useNavigate();
  const p = getParticipant();
  const [a, setA] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!p) return <Navigate to="/" replace />;

  // Name the versions by content so participants remember which was which.
  const textV = p.order === "text-first" ? "A" : "B";
  const videoV = textV === "A" ? "B" : "A";
  const set = (patch: Answers) => setA({ ...a, ...patch });

  const answeredCount = [
    a.preferred,
    a.preferred_why?.trim(),
    a.relatable?.trim(),
    a.explanation_convincing,
    a.explanation_improve?.trim(),
    a.clip_length,
    a.controls && a.controls.length > 0 ? "y" : undefined,
    a.inappropriate?.trim(),
    a.rewrite_feedback_useful,
    a.rewrite_experience?.trim(),
    ...(SHOW_DIARY ? [] : [a.other?.trim()]),
  ].filter(Boolean).length;
  const questionCount = SHOW_DIARY ? 10 : 11;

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
      <section className="card">
        <div className="step-bar">
          <p className="step">{SHOW_DIARY ? "Final questions · 1 of 2" : "Final questions"}</p>
          <span className="step-pill">{answeredCount} of {questionCount} answered · All optional</span>
        </div>
        <h1>Comparing the two versions</h1>
        <p className="muted">
          <strong>Version {textV}</strong> showed only a written reframe. <strong>Version {videoV}</strong> also included
          real-life video stories.
        </p>
      </section>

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
      </section>

      <section className="card">
        <h2>2. Video stories &amp; explainability</h2>
        <TextQ
          label="What made a video story feel relatable to you, or not relatable?"
          value={a.relatable}
          onChange={(v) => set({ relatable: v })}
          rows={2}
        />
        <div className="two-col" style={{ marginTop: 12 }}>
          <RatingScale
            label="How convincing was the “Why this story?” explanation?"
            low="1 · Not at all"
            high="7 · Very convincing"
            value={a.explanation_convincing}
            onChange={(v) => set({ explanation_convincing: v })}
          />
          <TextQ
            label="What would make that explanation more convincing?"
            value={a.explanation_improve}
            onChange={(v) => set({ explanation_improve: v })}
            rows={2}
          />
        </div>
        <div className="two-col" style={{ marginTop: 12 }}>
          <ChoiceQ
            label="How long should a video story be?"
            name="clip_length"
            options={["Under 30 seconds", "30–60 seconds", "1–2 minutes", "2–5 minutes", "Longer is fine"]}
            value={a.clip_length}
            onChange={(v) => set({ clip_length: v })}
          />
          <MultiQ
            label="Which controls would you want? (choose any)"
            options={[
              "Content warnings before a clip",
              "Skip a story",
              "Show me a different story",
              "Read a transcript instead of watching",
              "Choose the kind of speaker (age, background, etc.)",
              "Save a story for later",
              "Turn video stories off completely",
            ]}
            value={a.controls}
            onChange={(v) => set({ controls: v })}
          />
        </div>
        <TextQ
          label="Is there anything that would make a video story feel inappropriate or upsetting?"
          value={a.inappropriate}
          onChange={(v) => set({ inappropriate: v })}
          rows={2}
        />
      </section>

      <section className="card">
        <h2>3. Rewriting in your own words</h2>
        <div className="two-col" style={{ marginTop: 12 }}>
          <RatingScale
            label="How useful was the AI's feedback on your rewrite?"
            low="1 · Not at all"
            high="7 · Very useful"
            value={a.rewrite_feedback_useful}
            onChange={(v) => set({ rewrite_feedback_useful: v })}
          />
          <TextQ
            label="What was it like to write your own version, compared with just reading the AI's suggestion?"
            value={a.rewrite_experience}
            onChange={(v) => set({ rewrite_experience: v })}
            rows={3}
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
