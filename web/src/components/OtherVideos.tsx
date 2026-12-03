import { useState } from "react";
import { logEvent } from "../lib/api";
import { fmtTime } from "../lib/chapters";
import type { RankedClip } from "../types";

// A small, collapsed list of the verified clips that weren't recommended, so a reader can check whether the
// recommendations really were the most relevant ones. Clips from the same video are shown together under that
// video, which is placed by its best-ranked clip.
export default function OtherVideos(props: { ranking: RankedClip[]; participantId: string; entryId: string | null }) {
  const [open, setOpen] = useState(false);
  const others = props.ranking.filter((c) => !c.shown).sort((a, b) => a.rank - b.rank);
  if (!others.length) return null;
  const shownRanks = props.ranking.filter((c) => c.shown).map((c) => `#${c.rank}`);
  const shownVideos = new Set(props.ranking.filter((c) => c.shown).map((c) => c.video_id));
  const sentToAI = props.ranking.filter((c) => c.candidate).length;
  const videos = new Map<string, RankedClip[]>();
  for (const c of others) videos.set(c.video_id, [...(videos.get(c.video_id) ?? []), c]);

  function toggle() {
    if (!open) logEvent(props.participantId, props.entryId, "other_videos_open", { videos: videos.size, clips: others.length });
    setOpen(!open);
  }

  return (
    <div className="other-videos">
      <button type="button" className="other-toggle" aria-expanded={open} onClick={toggle}>
        {open ? "Hide other videos" : `Other videos (${videos.size})`}
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <>
          <p className="other-intro">
            All other verified clips, most relevant to what you wrote first, with moments from the same video together.
            {shownRanks.length > 0 && <> The ones above ranked {shownRanks.join(", ")}.</>}
            {sentToAI > 0 && <> The AI considered {sentToAI} shortlisted clips.</>}
          </p>
          <ol className="other-list">
            {[...videos.values()].map((clips) => {
              const best = clips[0];
              return (
                <li key={best.video_id} className="other-item">
                  <span className="other-rank">#{best.rank}</span>
                  <div className="other-body">
                    <div className="other-head">
                      <strong>{best.speaker_context || best.title}</strong>
                      {clips.length > 1 && <span className="other-count">{clips.length} moments</span>}
                    </div>
                    <p className="other-meta">
                      {best.channel} · {best.title}
                      {shownVideos.has(best.video_id) && <span className="other-tag">Another moment recommended above</span>}
                    </p>
                    <ul className="other-moments">
                      {clips.map((c) => {
                        const pct = Math.round(c.relevance * 100);
                        const at = c.best_match?.start_seconds ?? c.start_seconds;
                        return (
                          <li key={c.id} className="other-moment">
                            <div className="other-moment-head">
                              <span className="other-moment-rank">#{c.rank}</span>
                              <span className="other-time">
                                {fmtTime(c.start_seconds)}–{fmtTime(c.end_seconds)}
                              </span>
                              <span className="other-score" title="Relevance to what you wrote">
                                <span className="rel-bar" aria-hidden="true">
                                  <span style={{ width: `${pct}%` }} />
                                </span>
                                {pct}%
                              </span>
                              {c.candidate && <span className="other-tag">Sent to AI, not picked</span>}
                              {c.seen && <span className="other-tag">Seen before</span>}
                              <a
                                className="other-watch"
                                href={`https://www.youtube.com/watch?v=${encodeURIComponent(c.video_id)}&t=${Math.floor(at)}s`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => logEvent(props.participantId, props.entryId, "other_video_watch", { id: c.id, rank: c.rank })}
                              >
                                Watch ↗
                              </a>
                            </div>
                            <p className="other-match">
                              {c.best_match ? (
                                <>
                                  Closest moment ({fmtTime(c.best_match.start_seconds)}): “{c.best_match.text}”
                                </>
                              ) : (
                                c.summary
                              )}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
