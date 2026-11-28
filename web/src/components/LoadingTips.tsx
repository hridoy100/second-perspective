import { useEffect, useState } from "react";

// Shown while the model works (5–20 s). Tips carried over from the earlier Cognitive Reframing prototype.
const TIPS = [
  "Notice the exact words in your thought. Small shifts in wording can soften the tone.",
  "Speak to yourself the way you would to a close friend going through the same thing.",
  "Look for honest evidence that supports a fairer, more complete interpretation.",
  "Ask yourself: will this moment carry the same weight six months from now?",
  "Think of one small, realistic step you can take after reading this.",
];

export default function LoadingTips({ isVideo = false }: { isVideo?: boolean }) {
  const [i, setI] = useState(() => Math.floor(Math.random() * TIPS.length));
  useEffect(() => {
    const t = window.setInterval(() => setI((x) => (x + 1) % TIPS.length), 5000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="callout loading-card" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <div>
        <p className="callout-title">
          {isVideo ? "Generating a reframe & matching real-life stories…" : "Generating a balanced reframe…"}
        </p>
        <p className="tip-text">“{TIPS[i]}”</p>
        <p className="muted small">Usually takes 5–15 seconds.</p>
      </div>
    </div>
  );
}
