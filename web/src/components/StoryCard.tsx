import { useState } from "react";
import type { EmotionRating, FocusPart, FocusPartKind, Segment } from "../types";
import { logEvent } from "../lib/api";
import ClipPlayer from "./ClipPlayer";
import { chaptersOf, fmtTime } from "../lib/chapters";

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
  const [chapterNow, setChapterNow] = useState(-1);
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
  // Same chapters as the player's timeline, so the list and the bar match (times shown relative to the clip).
  const chapters = chaptersOf(focusParts, s.start_seconds, s.end_seconds);
  const severityLookup = new Map(userEmotions.map((e) => [e.emotion.toLowerCase(), e.intensity]));

  function playFullClip() {
    setOpen(true);
    setSeek({ t: s.start_seconds, n: Date.now() });
    log("story_play");
  }

  function playPart(part: FocusPart, from: number) {
    setOpen(true);
    setSeek({ t: from, n: Date.now() });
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
                onChapter={setChapterNow}
                arc={s.arc}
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
            {s.evidence && <p><q>{s.evidence.quote}</q> · {fmt(s.evidence.start_seconds)}</p>}
          </div>
          {s.differs && (
            <div className="differs">
              <span className="why-label">Where it differs</span>
              {s.differs}
            </div>
          )}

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
          <h4 className="focus-parts-head">Key moments</h4>
          <ol className="focus-parts-grid">
            {chapters.map((c, i) => {
              const part = c.part;
              if (!part) return null;
              const isPlaying = open && chapterNow === i;
              const severity = part.target_emotion ? severityLookup.get(part.target_emotion.toLowerCase()) : undefined;
              return (
                <li key={c.from}>
                  <button
                    type="button"
                    className={isPlaying ? "focus-part active" : "focus-part"}
                    aria-current={isPlaying ? "true" : undefined}
                    onClick={() => playPart(part, c.from)}
                  >
                    <span className="focus-part-top">
                      <span className="focus-time">{isPlaying ? "▶ Playing" : fmtTime(c.from - s.start_seconds)}</span>
                      <span className={`focus-badge ${part.kind}`}>{KIND_LABEL[part.kind]}</span>
                    </span>
                    <span className="focus-part-title">{part.title}</span>
                    {part.target_emotion && (
                      <span className="focus-emotion">
                        For feeling {part.target_emotion}
                        {severity ? ` (${severity}/10)` : ""}
                      </span>
                    )}
                    <span className="focus-part-text">{part.takeaway}</span>
                  </button>
                </li>
              );
            })}
          </ol>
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
