import { useEffect, useRef, useState } from "react";
import type { FocusPart } from "../types";

// Plays only the relevant part of a YouTube video. YouTube's own controls (and its full-video timeline) are
// hidden; this component draws a timeline that covers just the clip (e.g. 1:28-2:56 shown as 0:00-1:28),
// marks the reflection / learning / improvement moments on it, and stops at the clip's end.
// Uses the YouTube IFrame Player API so we can read the current time and seek.

type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  destroy(): void;
};
type YTNamespace = { Player: new (el: HTMLElement, opts: object) => YTPlayer };

let apiPromise: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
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

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const KIND_LABEL: Record<FocusPart["kind"], string> = { reflection: "Reflection", learning: "Learning", improvement: "Improvement" };

export default function ClipPlayer(props: {
  videoId: string;
  start: number;
  end: number;
  title: string;
  parts: FocusPart[];
  /** Jump here and play; change `n` to jump again to the same time. */
  seek: { t: number; n: number } | null;
  onEvent?: (type: string, extra?: object) => void;
}) {
  const { videoId, start, end, parts } = props;
  const duration = Math.max(1, end - start);
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false);
  const endedRef = useRef(false);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);

  // Create the player once per video/clip.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    loadYouTubeApi().then((YT) => {
      if (cancelled || !host.current) return;
      player.current = new YT.Player(host.current, {
        host: "https://www.youtube-nocookie.com",
        videoId,
        playerVars: { start, end, controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, autoplay: 1 },
        events: {
          onReady: () => {
            ready.current = true;
            player.current?.seekTo(props.seek?.t ?? start, true);
            player.current?.playVideo();
          },
          onStateChange: (e: { data: number }) => setPlaying(e.data === 1),
        },
      });
      // Keep the timeline in step, and stop at the end of the clip instead of running into the rest of the video.
      timer = window.setInterval(() => {
        const p = player.current;
        if (!p || !ready.current || endedRef.current) return;
        const t = p.getCurrentTime();
        if (t >= end - 0.3) {
          p.pauseVideo();
          setElapsed(duration);
          setEnded(true);
          endedRef.current = true;
          props.onEvent?.("clip_ended");
          p.seekTo(start, true);
          p.pauseVideo();
          return;
        }
        if (t < start - 1) p.seekTo(start, true);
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
    if (!props.seek || !ready.current || !player.current) return;
    jump(props.seek.t - start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.seek?.n]);

  function jump(offset: number) {
    const p = player.current;
    if (!p) return;
    const o = Math.max(0, Math.min(duration - 1, offset));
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

  // Moments can overlap; show the one that started most recently.
  const current = parts
    .filter((p) => start + elapsed >= p.start_seconds && start + elapsed < p.end_seconds)
    .sort((a, b) => b.start_seconds - a.start_seconds)[0];

  return (
    <div className="clip-player" ref={wrap}>
      <div className="video">
        <div ref={host} />
      </div>
      <div className="clip-controls">
        <button type="button" className="clip-btn" onClick={togglePlay} aria-label={ended ? "Replay clip" : playing ? "Pause" : "Play"}>
          {ended ? "↺" : playing ? "❚❚" : "▶"}
        </button>
        <div className="clip-track">
          <div className="clip-marks" aria-hidden="true">
            {parts.map((p, i) => (
              <span
                key={i}
                className={`clip-mark ${p.kind}${current === p ? " active" : ""}`}
                style={{
                  left: `${((p.start_seconds - start) / duration) * 100}%`,
                  width: `${Math.max(2, ((p.end_seconds - p.start_seconds) / duration) * 100)}%`,
                }}
                title={`${KIND_LABEL[p.kind]}: ${p.title}`}
              />
            ))}
          </div>
          <input
            type="range"
            className="clip-range"
            min={0}
            max={duration}
            step={1}
            value={Math.round(elapsed)}
            onChange={(e) => jump(Number(e.target.value))}
            aria-label="Position in clip"
            aria-valuetext={`${fmt(elapsed)} of ${fmt(duration)}`}
            style={{ ["--progress" as string]: `${(elapsed / duration) * 100}%` }}
          />
        </div>
        <span className="clip-time">
          {fmt(elapsed)} / {fmt(duration)}
        </span>
        <button type="button" className="clip-btn" onClick={fullscreen} aria-label="Full screen">
          ⛶
        </button>
      </div>
      {current && (
        <p className="clip-now small">
          <span className={`focus-badge ${current.kind}`}>{KIND_LABEL[current.kind]}</span> {current.title}
        </p>
      )}
    </div>
  );
}
