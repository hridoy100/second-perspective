import { useEffect, useState } from "react";

// Shown while the model works (5–20 s). Tips carried over from the earlier Cognitive Reframing prototype.
const TIPS = [
  "Notice the exact words in your thought. Small shifts can change the tone.",
  "Speak to yourself like you would to someone you care about.",
  "Look for honest evidence that supports a kinder interpretation.",
  "Ask yourself: what would I tell a friend who had this thought?",
  "Plan one small, kind action you can take after this.",
];

export default function LoadingTips() {
  const [i, setI] = useState(() => Math.floor(Math.random() * TIPS.length));
  useEffect(() => {
    const t = window.setInterval(() => setI((x) => (x + 1) % TIPS.length), 5000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="callout tip" role="status" aria-live="polite">
      <p className="callout-title">While you wait: a reflection tip</p>
      <p className="tip-text">“{TIPS[i]}”</p>
      <p className="muted small">Responses usually take 5–20 seconds.</p>
    </div>
  );
}
