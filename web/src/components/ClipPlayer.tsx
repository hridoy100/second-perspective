import { useEffect, useRef, useState } from "react";
import type { FocusPart, StoryArc } from "../types";
import { chaptersOf, fmtTime as fmt } from "../lib/chapters";
import ArcStrip, { STAGE_INFO, stageAt } from "./ArcStrip";

// Plays only the relevant part of a YouTube video. YouTube's own controls (and its full-video timeline) are
// hidden; this component draws a timeline that covers just the clip (e.g. 1:28-2:56 shown as 0:00-1:28),
// split into YouTube-style chapters at the key moments, and stops at the clip's end.
// Uses the YouTube IFrame Player API so we can read the current time and seek.

export type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  destroy(): void;
};
export type YTNamespace = { Player: new (el: HTMLElement, opts: object) => YTPlayer };

let apiPromise: Promise<YTNamespace> | null = null;
export function loadYouTubeApi(): Promise<YTNamespace> {
  const w = window as unknown as { YT?: YTNamespace & { loaded?: number }; onYouTubeIframeAPIReady?: () => void };
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const prev = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(w.YT!);
      };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(s);
    });
  }
  return apiPromise;
}


export default function ClipPlayer(props: {
  videoId: string;
  start: number;
  end: number;
  title: string;
  parts: FocusPart[];
  /** Jump here and play; change `n` to jump again to the same time. */
  seek: { t: number; n: number } | null;
  onEvent?: (type: string, extra?: object) => void;
  /** Index (in chaptersOf order) of the chapter now playing. */
  onChapter?: (index: number) => void;
  /** Story stages and tone, drawn above the progress bar when present. */
  arc?: StoryArc | null;
}) {
  const { videoId, start, end, parts } = props;
  const duration = Math.max(1, end - start);
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false);
  const endedRef = useRef(false);
  // Where playback should be. While the video is still loading YouTube reports time 0, and correcting that must go
  // to the moment that was asked for, not back to the clip's start.
  const wanted = useRef(start);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [hoverAt, setHoverAt] = useState<number | null>(null);

  // Create the player once per video/clip.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    wanted.current = Math.max(start, Math.min(end - 1, props.seek?.t ?? start));
    loadYouTubeApi().then((YT) => {
      if (cancelled || !host.current) return;
      player.current = new YT.Player(host.current, {
        host: "https://www.youtube-nocookie.com",
        videoId,
        playerVars: { start: Math.floor(wanted.current), end, controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, autoplay: 1 },
        events: {
          onReady: () => {
            ready.current = true;
            player.current?.seekTo(wanted.current, true);
            player.current?.playVideo();
          },
          onStateChange: (e: { data: number }) => setPlaying(e.data === 1),
        },
      });
      // Keep the timeline in step, and stop at the end of the clip instead of running into the rest of the video.
      timer = window.setInterval(() => {
        const p = player.current;
        if (!p || !ready.current || endedRef.current || dragging.current) return;
        const t = p.getCurrentTime();
        if (t >= end - 0.3) {
          p.pauseVideo();
          setElapsed(duration);
          setEnded(true);
          endedRef.current = true;
          props.onEvent?.("clip_ended");
          wanted.current = start;
          p.seekTo(start, true);
          p.pauseVideo();
          return;
        }
        if (t < start - 1) {
          p.seekTo(wanted.current, true);
          return;
        }
        setElapsed(Math.max(0, Math.min(duration, t - start)));
      }, 250);
    });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      player.current?.destroy();
      player.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, start, end]);

  // Jump requests from outside (e.g. "Watch reflection" buttons).
  useEffect(() => {
    if (!props.seek) return;
    if (!ready.current || !player.current) {
      wanted.current = Math.max(start, Math.min(end - 1, props.seek.t)); // used once the player is ready
      return;
    }
    jump(props.seek.t - start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.seek?.n]);

  function jump(offset: number) {
    const p = player.current;
    if (!p) return;
    const o = Math.max(0, Math.min(duration - 1, offset));
    wanted.current = start + o;
    p.seekTo(start + o, true);
    p.playVideo();
    setElapsed(o);
    setEnded(false);
    endedRef.current = false;
  }

  function togglePlay() {
    const p = player.current;
    if (!p) return;
    if (ended) {
      jump(0);
      props.onEvent?.("clip_replay");
    } else if (playing) {
      p.pauseVideo();
      props.onEvent?.("clip_pause", { at: Math.round(elapsed) });
    } else {
      p.playVideo();
      props.onEvent?.("clip_resume", { at: Math.round(elapsed) });
    }
  }

  function fullscreen() {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else el.requestFullscreen?.();
  }

  const chapters = chaptersOf(parts, start, end);
  const pos = start + elapsed;
  const chapterAt = (t: number) => Math.max(0, chapters.findIndex((c, i) => t < c.to || i === chapters.length - 1));
  const cur = chapterAt(pos);
  const curPart = chapters[cur]?.part;
  useEffect(() => {
    props.onChapter?.(cur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur]);

  // Seconds into the clip under the pointer.
  const offsetAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
  };
  const hoverChapter = hoverAt === null ? null : chapters[chapterAt(start + hoverAt)];
  const arc = props.arc?.stages?.length ? props.arc : null;
  const stageNow = stageAt(arc, pos);
  const hoverStage = hoverAt === null ? null : stageAt(arc, start + hoverAt);

  return (
    <div className="clip-player" ref={wrap}>
      <div className="video">
        <div ref={host} />
      </div>
      <div className="yt-controls">
        {arc && <ArcStrip arc={arc} start={start} end={end} pos={pos} />}
        <div
          ref={bar}
          className={`yt-bar${hoverAt !== null ? " hovering" : ""}`}
          role="slider"
          tabIndex={0}
          aria-label="Position in clip"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(elapsed)}
          aria-valuetext={`${fmt(elapsed)} of ${fmt(duration)}${curPart ? `, ${curPart.title}` : ""}`}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            setElapsed(offsetAt(e.clientX));
          }}
          onPointerMove={(e) => {
            const t = offsetAt(e.clientX);
            setHoverAt(t);
            if (dragging.current) setElapsed(t);
          }}
          onPointerUp={(e) => {
            if (!dragging.current) return;
            dragging.current = false;
            const t = offsetAt(e.clientX);
            jump(t);
            props.onEvent?.("clip_seek", { to: Math.round(t) });
          }}
          onPointerLeave={() => !dragging.current && setHoverAt(null)}
          onKeyDown={(e) => {
            const step = { ArrowRight: 5, ArrowLeft: -5, ArrowUp: 5, ArrowDown: -5 }[e.key];
            if (step !== undefined) jump(elapsed + step);
            else if (e.key === "Home") jump(0);
            else if (e.key === "End") jump(duration - 1);
            else return;
            e.preventDefault();
          }}
        >
          <div className="yt-chapters">
            {chapters.map((c) => (
              <div
                key={c.from}
                className={`yt-chapter${hoverChapter === c ? " hover" : ""}`}
                style={{ flexGrow: c.to - c.from }}
              >
                <div className="yt-fill" style={{ width: `${Math.max(0, Math.min(1, (pos - c.from) / (c.to - c.from))) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="yt-thumb" style={{ left: `${(elapsed / duration) * 100}%` }} />
          {hoverAt !== null && (
            <div className="yt-tip" style={{ left: `clamp(70px, ${(hoverAt / duration) * 100}%, calc(100% - 70px))` }}>
              {hoverChapter?.part && <span className="yt-tip-title">{hoverChapter.part.title}</span>}
              <span className="yt-tip-time">
                {hoverStage && (
                  <span className="yt-tip-stage">
                    <span className="stage-dot" style={{ background: STAGE_INFO[hoverStage].color }} />
                    {STAGE_INFO[hoverStage].label} ·{" "}
                  </span>
                )}
                {fmt(hoverAt)}
              </span>
            </div>
          )}
        </div>
        <div className="yt-row">
          <button type="button" className="clip-btn" onClick={togglePlay} aria-label={ended ? "Replay clip" : playing ? "Pause" : "Play"}>
            {ended ? "↺" : playing ? "❚❚" : "▶"}
          </button>
          <span className="clip-time">
            {fmt(elapsed)} / {fmt(duration)}
          </span>
          {stageNow && (
            <span className="stage-pill">
              <span className="stage-dot" style={{ background: STAGE_INFO[stageNow].color }} />
              {STAGE_INFO[stageNow].label}
            </span>
          )}
          {curPart && (
            <span className="yt-chapter-name" aria-live="polite">
              <span aria-hidden="true">•</span> {curPart.title}
            </span>
          )}
          <span className="yt-spacer" />
          <button type="button" className="clip-btn" onClick={fullscreen} aria-label="Full screen">
            ⛶
          </button>
        </div>
      </div>
    </div>
  );
}
