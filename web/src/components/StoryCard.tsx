import { useState } from "react";
import type { Segment } from "../types";
import { logEvent } from "../lib/api";

function fmt(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

type Props = { segment: Segment; participantId?: string; entryId: string | null };

export default function StoryCard({ segment: s, participantId, entryId }: Props) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [notRelevant, setNotRelevant] = useState(false);
  const log = (type: string, extra?: object) => logEvent(participantId, entryId, type, { segment_id: s.id, ...extra });

  const duration = s.end_seconds - s.start_seconds;
  const src =
    `https://www.youtube-nocookie.com/embed/${encodeURIComponent(s.video_id)}` +
    `?start=${s.start_seconds}&end=${s.end_seconds}&autoplay=1&rel=0&modestbranding=1`;
  const link = `https://www.youtube.com/watch?v=${encodeURIComponent(s.video_id)}&t=${s.start_seconds}s`;

  if (hidden) {
    return (
      <div className="card story skipped">
        <span className="muted">Story skipped.</span>
        <button className="link" onClick={() => { setHidden(false); log("story_unskip"); }}>Show again</button>
      </div>
    );
  }

  return (
    <article className="card story">
      <div className="story-head">
        <h3>{s.speaker_context || "A personal story"}</h3>
        <span className="muted small">{fmt(duration)} clip · {s.channel}</span>
      </div>

      <div className="why">
        <strong>Why this story?</strong> {s.why}
      </div>

      {s.content_warnings.length > 0 && (
        <p className="warning">⚠️ Content note: {s.content_warnings.join(", ")}</p>
      )}

      {open ? (
        <div className="video">
          <iframe
            src={src}
            title={s.title}
            allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : (
        <button className="play" onClick={() => { setOpen(true); log("story_play"); }}>
          ▶ Watch the clip ({fmt(s.start_seconds)}–{fmt(s.end_seconds)})
        </button>
      )}

      <div className="story-actions">
        <button className="secondary" onClick={() => { setHidden(true); setOpen(false); log("story_skip"); }}>Skip</button>
        <button
          className={notRelevant ? "secondary active" : "secondary"}
          onClick={() => { setNotRelevant(!notRelevant); log(notRelevant ? "story_relevant_undo" : "story_not_relevant"); }}
        >
          {notRelevant ? "Marked not relevant" : "Not relevant to me"}
        </button>
        <a href={link} target="_blank" rel="noreferrer" onClick={() => log("story_open_youtube")}>
          Open on YouTube ↗
        </a>
      </div>
      <p className="muted small">Source: “{s.title}”</p>
    </article>
  );
}
