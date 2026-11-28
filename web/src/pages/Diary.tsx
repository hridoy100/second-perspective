import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import RatingScale from "../components/RatingScale";
import { ChoiceQ, TextQ } from "../components/Questions";
import { saveStudyResponse } from "../lib/api";
import { getParticipant, recordStudySection } from "../lib/session";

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
      recordStudySection("video_diary", a);
      nav("/done");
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
          <p className="step">Final questions · 2 of 2</p>
          <span className="step-pill">Concept feedback · All optional</span>
        </div>
        <h1>A future idea: video or voice diary</h1>
        <p>
          Instead of typing, imagine recording a short video or voice note. The system would transcribe your words so
          you can review and edit them first, and then respond—without analysing your face or diagnosing anything from
          your voice.
        </p>

        <div className="mock" aria-label="Mockup of the video diary idea">
          <div className="mock-step">
            <div className="mock-title">1. Speak or record</div>
            <div className="mock-screen record">
              <div className="mock-timer">
                <span className="rec-dot" aria-hidden="true" /> 0:42
              </div>
              <div className="mock-wave" aria-hidden="true">
                <span style={{ height: 8 }} />
                <span style={{ height: 16 }} />
                <span style={{ height: 11 }} />
                <span style={{ height: 20 }} />
                <span style={{ height: 14 }} />
                <span style={{ height: 9 }} />
                <span style={{ height: 17 }} />
                <span style={{ height: 12 }} />
              </div>
              <span className="muted small">Tap to stop · Stays private</span>
            </div>
          </div>
          <div className="mock-step">
            <div className="mock-title">2. Review what it understood</div>
            <div className="mock-screen">
              <p className="small"><strong>Situation:</strong> Got rejected from an internship.</p>
              <p className="small"><strong>Thought:</strong> “I'll never succeed.”</p>
              <span className="mock-btn">✎ Edit transcript</span>
            </div>
          </div>
          <div className="mock-step">
            <div className="mock-title">3. Get reframe &amp; stories</div>
            <div className="mock-screen">
              <p className="small">Another way to look at it…</p>
              <div className="mock-video">▶ Matched story clip</div>
            </div>
          </div>
        </div>
        <p className="muted small">Concept illustration only—nothing is recorded in this prototype.</p>
      </section>

      <section className="card">
        <h2>Your thoughts on this idea</h2>
        <div className="two-col" style={{ marginTop: 12 }}>
          <RatingScale
            label="Would you rather speak or type about a situation like this?"
            low="1 · Prefer typing"
            high="7 · Prefer speaking"
            value={a.speak_vs_type}
            onChange={(v) => set({ speak_vs_type: v })}
          />
          <ChoiceQ
            label="Would you want to review and correct what the system understood before it responds?"
            name="review"
            options={["Yes", "No", "Not sure"]}
            value={a.review_before_response}
            onChange={(v) => set({ review_before_response: v })}
          />
        </div>

        <div className="two-col" style={{ marginTop: 12 }}>
          <TextQ
            label="When, if ever, would you use a video or voice diary like this?"
            value={a.when_use}
            onChange={(v) => set({ when_use: v })}
            rows={2}
          />
          <TextQ
            label="Any concerns about recording yourself (privacy, how it's interpreted, etc.)?"
            value={a.concerns}
            onChange={(v) => set({ concerns: v })}
            rows={2}
          />
        </div>

        <TextQ
          label="Anything else you'd like to tell us about the prototype?"
          value={a.other}
          onChange={(v) => set({ other: v })}
          rows={2}
        />

        {err && <p className="error">{err}</p>}
        <div className="row end" style={{ marginTop: 12 }}>
          <button type="button" onClick={submit} disabled={busy}>
            {busy ? "Saving…" : "Finish study →"}
          </button>
        </div>
      </section>
    </>
  );
}
