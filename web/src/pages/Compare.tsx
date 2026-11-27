import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import RatingScale from "../components/RatingScale";
import { ChoiceQ, MultiQ, TextQ } from "../components/Questions";
import { saveStudyResponse } from "../lib/api";
import { getParticipant } from "../lib/session";

type Answers = {
  preferred?: string;
  preferred_why?: string;
  relatable?: string;
  explanation_convincing?: number;
  explanation_improve?: string;
  clip_length?: string;
  controls?: string[];
  inappropriate?: string;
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

  async function submit() {
    if (!p) return;
    setBusy(true);
    setErr("");
    try {
      await saveStudyResponse(p.id, "comparison", { ...a, order: p.order });
      nav("/diary");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your answers.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <p className="step">Final questions · 1 of 2</p>
      <h1>Comparing the two versions</h1>
      <p className="muted">
        Version {textV} showed only a written reframe. Version {videoV} also showed real-life video stories.
        All questions are optional.
      </p>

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
      <TextQ label="Why?" value={a.preferred_why} onChange={(v) => set({ preferred_why: v })} />
      <TextQ
        label="What made a video story feel relatable to you, or not relatable?"
        value={a.relatable}
        onChange={(v) => set({ relatable: v })}
      />
      <RatingScale
        label="How convincing was the “Why this story?” explanation?"
        low="Not at all" high="Very"
        value={a.explanation_convincing}
        onChange={(v) => set({ explanation_convincing: v })}
      />
      <TextQ
        label="What would make that explanation more convincing?"
        value={a.explanation_improve}
        onChange={(v) => set({ explanation_improve: v })}
      />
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
      <TextQ
        label="Is there anything that would make a video story feel inappropriate or upsetting?"
        value={a.inappropriate}
        onChange={(v) => set({ inappropriate: v })}
      />

      {err && <p className="error">{err}</p>}
      <div className="row end">
        <button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Next →"}</button>
      </div>
    </section>
  );
}
