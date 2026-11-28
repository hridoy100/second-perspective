import { useState } from "react";
import type { EmotionRating, FocusPart, FocusPartKind, Segment } from "../types";
import { logEvent } from "../lib/api";
import ClipPlayer from "./ClipPlayer";

function fmt(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

const KIND_LABEL: Record<FocusPartKind, string> = {
  reflection: "Reflection",
  learning: "Learning",
  improvement: "Improvement",
};

type Props = {
  segment: Segment;
  participantId?: string;
  entryId: string | null;
  userEmotions?: EmotionRating[];
};

export default function StoryCard({ segment: s, participantId, entryId, userEmotions = [] }: Props) {
  const [open, setOpen] = useState(false);
  const [activePart, setActivePart] = useState<FocusPart | null>(null);
  const [hidden, setHidden] = useState(false);
  const [seek, setSeek] = useState<{ t: number; n: number } | null>(null);
  const [notRelevant, setNotRelevant] = useState(false);
  const [relate, setRelate] = useState(false);
  // Report flow from the earlier prototype: ask once to confirm, then thank and hide.
  const [report, setReport] = useState<"none" | "confirm" | "done">("none");
  const log = (type: string, extra?: object) => logEvent(participantId, entryId, type, { segment_id: s.id, ...extra });

  const duration = Math.max(0, s.end_seconds - s.start_seconds);
  const link = `https://www.youtube.com/watch?v=${encodeURIComponent(s.video_id)}&t=${s.start_seconds}s`;

  const focusParts = s.focus_parts ?? [];
  const severityLookup = new Map(userEmotions.map((e) => [e.emotion.toLowerCase(), e.intensity]));

  function playFullClip() {
    setActivePart(null);
    setOpen(true);
    setSeek({ t: s.start_seconds, n: Date.now() });
    log("story_play");
  }

  function playPart(part: FocusPart) {
    setActivePart(part);
    setOpen(true);
    setSeek({ t: part.start_seconds, n: Date.now() });
    log("story_part_play", {
      kind: part.kind,
      target_emotion: part.target_emotion,
      start_seconds: part.start_seconds,
      end_seconds: part.end_seconds,
    });
  }

  if (report === "done") {
    return (
      <div className="card story skipped">
        <span>Thank you for letting us know. We've hidden this clip and flagged it for review.</span>
      </div>
    );
  }

  if (report === "confirm") {
    return (
      <div className="card story">
        <p><strong>Report this clip as inappropriate or upsetting?</strong></p>
        <p className="muted small">“{s.title}” · {s.channel}</p>
        <div className="story-actions">
          <button
            type="button"
            className="danger"
            onClick={() => {
              setReport("done");
              setOpen(false);
              log("story_report");
            }}
          >
            Yes, report it
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setReport("none");
              log("story_report_cancel");
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (hidden) {
    return (
      <div className="card story skipped">
        <span className="muted">Story skipped ({s.speaker_context || s.channel}).</span>
        <button
          type="button"
          className="link"
          onClick={() => {
            setHidden(false);
            log("story_unskip");
          }}
        >
          Show again
        </button>
      </div>
    );
  }

  return (
    <article className="card story">
      <div className="story-head">
        <div>
          <h3>{s.speaker_context || "A personal story"}</h3>
          <span className="muted small">{s.channel}</span>
        </div>
        <div className="story-meta">
          <span className="duration-badge">{fmt(duration)} clip</span>
        </div>
      </div>

      {s.content_warnings.length > 0 && (
        <p className="warning" role="note">
          <strong>Content note:</strong> {s.content_warnings.join(", ")}
        </p>
      )}

      <div className="story-split">
        <div>
          {open ? (
            <>
              <ClipPlayer
                videoId={s.video_id}
                start={s.start_seconds}
                end={s.end_seconds}
                title={s.title}
                parts={focusParts}
                seek={seek}
                onEvent={(type, extra) => log(type, extra)}
              />
            </>
          ) : (
            <button
              type="button"
              className="video-preview"
              onClick={playFullClip}
              style={{
                // The video's own YouTube thumbnail, darkened so the play button and text stay readable.
                backgroundImage: `linear-gradient(rgba(12, 20, 38, 0.55), rgba(12, 20, 38, 0.7)), url(https://i.ytimg.com/vi/${encodeURIComponent(s.video_id)}/hqdefault.jpg)`,
              }}
            >
              <span className="play-circle" aria-hidden="true">▶</span>
              <span><strong>Watch full clip</strong></span>
              <span className="video-preview-time">
                {fmt(s.start_seconds)}–{fmt(s.end_seconds)} ({fmt(duration)})
              </span>
            </button>
          )}
        </div>

        <div>
          <div className="why">
            <span className="why-label">Why this story?</span>
            {s.why}
          </div>

          {(s.challenge || s.how_they_coped) && (
            <details
              className="story-context"
              onToggle={(e) => {
                if ((e.currentTarget as HTMLDetailsElement).open) log("story_context_open");
              }}
            >
              <summary>About this clip (context &amp; takeaway)</summary>
              {s.challenge && <p><strong>Situation:</strong> {s.challenge}</p>}
              {s.how_they_coped && <p><strong>What helped them:</strong> {s.how_they_coped}</p>}
            </details>
          )}

          <div className="story-actions">
            <button
              type="button"
              className={relate ? "secondary active" : "secondary"}
              aria-pressed={relate}
              onClick={() => {
                setRelate(!relate);
                log(relate ? "story_unrelate" : "story_relate");
              }}
            >
              {relate ? "♥ I relate" : "♡ I relate"}
            </button>
            <button
              type="button"
              className={notRelevant ? "secondary active" : "secondary"}
              aria-pressed={notRelevant}
              onClick={() => {
                setNotRelevant(!notRelevant);
                log(notRelevant ? "story_relevant_undo" : "story_not_relevant");
              }}
            >
              {notRelevant ? "✓ Not relevant" : "Not relevant"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setHidden(true);
                setOpen(false);
                log("story_skip");
              }}
            >
              Skip
            </button>
          </div>
        </div>
      </div>

      {focusParts.length > 0 && (
        <div className="focus-parts">
          <div className="focus-parts-head">
            <strong>Key moments</strong>
          </div>
          <div className="focus-parts-grid">
            {focusParts.map((part, idx) => {
              const isPlaying =
                open &&
                activePart?.kind === part.kind &&
                activePart?.start_seconds === part.start_seconds;
              const matchedSeverity = part.target_emotion
                ? severityLookup.get(part.target_emotion.toLowerCase())
                : undefined;

              return (
                <div key={`${part.kind}-${idx}`} className={isPlaying ? "focus-part active" : "focus-part"}>
                  <div className="focus-part-top">
                    <span className={`focus-badge ${part.kind}`}>{KIND_LABEL[part.kind]}</span>
                    <span className="muted small">{fmt(part.start_seconds)}–{fmt(part.end_seconds)}</span>
                  </div>
                  <div className="focus-part-title">{part.title}</div>
                  {part.target_emotion && (
                    <div className="focus-emotion">
                      For feeling <strong>{part.target_emotion}</strong>
                      {matchedSeverity ? ` (${matchedSeverity}/10)` : ""}
                    </div>
                  )}
                  <p className="focus-part-text">{part.takeaway}</p>
                  <button
                    type="button"
                    className={isPlaying ? "btn-sm" : "secondary btn-sm"}
                    onClick={() => playPart(part)}
                  >
                    {isPlaying ? "▶ Playing this part" : `▶ Watch ${KIND_LABEL[part.kind].toLowerCase()}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="story-links small">
        <span />
        <div className="row" style={{ gap: 14 }}>
          <a href={link} target="_blank" rel="noreferrer" onClick={() => log("story_open_youtube")}>
            Open on YouTube ↗
          </a>
          <button
            type="button"
            className="link"
            onClick={() => {
              setReport("confirm");
              log("story_report_open");
            }}
          >
            ⚑ Report
          </button>
        </div>
      </div>
    </article>
  );
}
