import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import RatingScale from "../components/RatingScale";
import { ChoiceQ, TextQ } from "../components/Questions";
import { saveStudyResponse } from "../lib/api";
import { getParticipant } from "../lib/session";

type Answers = {
  speak_vs_type?: number;
  when_use?: string;
  concerns?: string;
  review_before_response?: string;
  other?: string;
};

// A non-functional mockup of the video-diary idea, shown only to collect opinions.
export default function Diary() {
  const nav = useNavigate();
  const p = getParticipant();
  const [a, setA] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!p) return <Navigate to="/" replace />;
  const set = (patch: Answers) => setA({ ...a, ...patch });

  async function submit() {
    if (!p) return;
    setBusy(true);
    setErr("");
    try {
      await saveStudyResponse(p.id, "video_diary", a);
      nav("/done");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your answers.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <p className="step">Final questions · 2 of 2</p>
      <h1>A future idea: video diary</h1>
      <p>
        Instead of typing, you could record a short video or voice note about what happened. The system would turn
        your words into text, show you what it understood so you can correct it, and then respond. It would
        <strong> not</strong> try to diagnose anything from your face or voice.
      </p>

      <div className="mock" aria-label="Mockup of the video diary idea">
        <div className="mock-step">
          <div className="mock-title">1. Record</div>
          <div className="mock-screen record">
            <span className="rec-dot" /> 0:42
            <span className="muted small">Tap to stop</span>
          </div>
        </div>
        <div className="mock-step">
          <div className="mock-title">2. Check what it understood</div>
          <div className="mock-screen">
            <p className="small"><strong>Situation:</strong> Got rejected from an internship.</p>
            <p className="small"><strong>Thought:</strong> “I'll never succeed.”</p>
            <span className="mock-btn">✎ Edit</span>
          </div>
        </div>
        <div className="mock-step">
          <div className="mock-title">3. Get a reframe + stories</div>
          <div className="mock-screen">
            <p className="small">Another way to look at it…</p>
            <div className="mock-video">▶</div>
          </div>
        </div>
      </div>
      <p className="muted small">This is only a picture of the idea. Nothing is recorded.</p>

      <RatingScale
        label="Would you rather speak or type about a situation like this?"
        low="Type" high="Speak"
        value={a.speak_vs_type}
        onChange={(v) => set({ speak_vs_type: v })}
      />
      <TextQ label="When, if ever, would you use a video or voice diary like this?" value={a.when_use} onChange={(v) => set({ when_use: v })} />
      <TextQ label="Any concerns about recording yourself (privacy, how it's interpreted, etc.)?" value={a.concerns} onChange={(v) => set({ concerns: v })} />
      <ChoiceQ
        label="Would you want to review and correct what the system understood before it responds?"
        name="review"
        options={["Yes", "No", "Not sure"]}
        value={a.review_before_response}
        onChange={(v) => set({ review_before_response: v })}
      />
      <TextQ label="Anything else you'd like to tell us about the prototype?" value={a.other} onChange={(v) => set({ other: v })} />

      {err && <p className="error">{err}</p>}
      <div className="row end">
        <button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Finish"}</button>
      </div>
    </section>
  );
}
