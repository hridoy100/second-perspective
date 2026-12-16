import { useEffect, useRef, useState } from "react";
import { CHAPTER_INFO, type StoryMoment } from "../types";
import { logEvent } from "../lib/api";
import { fmtTime as fmt } from "../lib/chapters";
import ClipPlayer, { loadYouTubeApi, type YTPlayer } from "./ClipPlayer";

// The storyline: moments from different clips, one per chapter (felt / turn / helped), played back to back on one
// timeline. One YouTube player loads each clip in turn; while it switches to a new speaker an overlay names who is
// next, and a mark on the timeline shows where the speaker changes. Each moment can also be watched as the whole
// clip it came from, so it is never only seen out of context.

type Player = YTPlayer & {
  loadVideoById(o: { videoId: string; startSeconds: number }): void;
  getVideoData?(): { video_id?: string };
};

const keyOf = (m: StoryMoment) => `${m.chapter}:${m.segment_id}`;
const speakerOf = (m: StoryMoment) => m.speaker_context || m.channel;

/**
 * The moments on screen after `round` presses of "Show another video" (the button beside "Hide video stories"): each
 * press moves every chapter that has one to its next alternate from another video; a chapter out of alternates keeps
 * its last one.
 */
export function storylineMoments(moments: StoryMoment[], round: number): StoryMoment[] {
  return moments.map((m) => {
    const alts = m.alternates ?? [];
    return round > 0 && alts.length ? alts[Math.min(round, alts.length) - 1] : m;
  });
}

/** How many times "Show another video" can still bring a new video for at least one chapter. */
export const swapRounds = (moments: StoryMoment[]) => Math.max(0, ...moments.map((m) => m.alternates?.length ?? 0));

export default function Storyline(props: {
  moments: StoryMoment[];
  participantId?: string;
  entryId: string | null;
  /** Presses of "Show another video" so far (see storylineMoments). */
  round?: number;
  /** Play moment `i` (from the conversation's video explanation); `n` makes each request new. */
  playRequest?: { i: number; n: number } | null;
}) {
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const round = props.round ?? 0;
  const list = storylineMoments(props.moments, round).filter((m) => !removed.has(keyOf(m)));
  const log = (type: string, extra?: object) => logEvent(props.participantId, props.entryId, type, extra);

  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const [local, setLocal] = useState(0); // seconds into the current moment
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [hoverAt, setHoverAt] = useState<number | null>(null);
  const [context, setContext] = useState<{ key: string; n: number } | null>(null);
  const [relate, setRelate] = useState<Set<string>>(new Set());
  const [notRelevant, setNotRelevant] = useState<Set<string>>(new Set());
  const [reporting, setReporting] = useState<string | null>(null);

  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const ready = useRef(false);
  const openRef = useRef(false);
  openRef.current = open;
  const loaded = useRef(""); // video id in the player
  const wanted = useRef(0); // absolute time playback should be at
  const idxRef = useRef(0);
  const endedRef = useRef(false);
  const switchingRef = useRef(false);
  const dragging = useRef(false);
  const listRef = useRef(list);
  listRef.current = list;

  const durations = list.map((m) => Math.max(1, m.end_seconds - m.start_seconds));
  const offsets = durations.map((_, i) => durations.slice(0, i).reduce((a, b) => a + b, 0));
  const total = durations.reduce((a, b) => a + b, 0);
  const speakers = new Set(list.map((m) => m.video_id)).size;
  const warnings = [...new Set(list.flatMap((m) => m.content_warnings))];
  const cur = list[idx];
  const pos = (offsets[idx] ?? 0) + local;

  function go(i: number, offset = 0) {
    const p = player.current;
    const m = listRef.current[i];
    if (!p || !m) return;
    const o = Math.max(0, Math.min(m.end_seconds - m.start_seconds - 1, offset));
    idxRef.current = i;
    setIdx(i);
    setLocal(o);
    wanted.current = m.start_seconds + o;
    endedRef.current = false;
    setEnded(false);
    if (loaded.current !== m.video_id) {
      loaded.current = m.video_id;
      switchingRef.current = true;
      setSwitching(true);
      p.loadVideoById({ videoId: m.video_id, startSeconds: wanted.current });
    } else {
      p.seekTo(wanted.current, true);
      p.playVideo();
    }
  }
  const goRef = useRef(go);
  goRef.current = go;

  // One player for the whole storyline, created as soon as the storyline is on screen and left paused behind the
  // thumbnail, so pressing play starts the video at once instead of first loading YouTube's player.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const first = listRef.current[idxRef.current];
    if (!first) return;
    loaded.current = first.video_id;
    wanted.current = first.start_seconds;
    loadYouTubeApi().then((YT) => {
      if (cancelled || !host.current) return;
      player.current = new YT.Player(host.current, {
        host: "https://www.youtube-nocookie.com",
        videoId: first.video_id,
        playerVars: { start: Math.floor(first.start_seconds), controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, autoplay: 0 },
        events: {
          onReady: () => {
            ready.current = true;
            // Pressed play before the player was ready: start now.
            if (openRef.current) goRef.current(idxRef.current, wanted.current - (listRef.current[idxRef.current]?.start_seconds ?? 0));
          },
          onStateChange: (e: { data: number }) => setPlaying(e.data === 1),
        },
      }) as Player;
      timer = window.setInterval(() => {
        const p = player.current;
        const i = idxRef.current;
        const m = listRef.current[i];
        if (!p || !ready.current || !openRef.current || !m || endedRef.current || dragging.current) return;
        const id = p.getVideoData?.().video_id;
        if (id && id !== m.video_id) return; // the next clip is still loading
        const t = p.getCurrentTime();
        if (switchingRef.current) {
          if (t < m.start_seconds - 1 || t > m.end_seconds) return;
          switchingRef.current = false;
          setSwitching(false);
        }
        if (t >= m.end_seconds - 0.3) {
          if (i < listRef.current.length - 1) {
            goRef.current(i + 1);
            log("storyline_moment", { index: i + 1, chapter: listRef.current[i + 1].chapter, segment_id: listRef.current[i + 1].segment_id, auto: true });
          } else {
            p.pauseVideo();
            endedRef.current = true;
            setEnded(true);
            setLocal(m.end_seconds - m.start_seconds);
            log("storyline_ended");
          }
          return;
        }
        if (t < m.start_seconds - 1) {
          p.seekTo(wanted.current, true);
          return;
        }
        setLocal(Math.max(0, t - m.start_seconds));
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
  }, []);

  // A moment was reported: stop, and start again from the first remaining moment when played.
  useEffect(() => {
    if (!player.current) return;
    player.current.pauseVideo();
    endedRef.current = true;
    setEnded(true);
    idxRef.current = 0;
    setIdx(0);
    setLocal(0);
  }, [removed]);

  // "Show another video" brought other videos: play the new moment in place of the one that was playing, and close a
  // whole clip that is no longer in the storyline.
  const firstRound = useRef(true);
  useEffect(() => {
    if (firstRound.current) {
      firstRound.current = false;
      return;
    }
    setContext((c) => (c && listRef.current.some((m) => keyOf(m) === c.key) ? c : null));
    if (!openRef.current || !ready.current) return;
    const i = Math.min(idxRef.current, listRef.current.length - 1);
    if (!endedRef.current) goRef.current(Math.max(0, i));
  }, [round]);

  // The conversation's video explanation asked to play a moment: bring the storyline into view and play it.
  useEffect(() => {
    const r = props.playRequest;
    if (!r || !listRef.current[r.i]) return;
    wrap.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    startRef.current(r.i);
    log("storyline_moment", { index: r.i, chapter: listRef.current[r.i].chapter, segment_id: listRef.current[r.i].segment_id, from: "video_bridge" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.playRequest?.n]);

  function start(i = 0) {
    if (!open) {
      openRef.current = true;
      setOpen(true);
      log("storyline_play", { index: i });
    }
    idxRef.current = i;
    setIdx(i);
    wanted.current = list[i]?.start_seconds ?? 0;
    // Inside the click, so the browser lets it play; if the player is still loading, onReady starts it.
    if (ready.current) go(i);
    if (context) setContext(null);
  }
  const startRef = useRef(start);
  startRef.current = start;

  function togglePlay() {
    const p = player.current;
    if (!p) return;
    if (ended) {
      go(0);
      log("storyline_replay");
    } else if (playing) {
      p.pauseVideo();
      log("storyline_pause", { at: Math.round(pos) });
    } else {
      p.playVideo();
      log("storyline_resume", { at: Math.round(pos) });
    }
  }

  const momentAt = (t: number) => Math.max(0, offsets.findIndex((o, i) => t < o + durations[i] || i === list.length - 1));
  const seekTo = (t: number) => {
    const i = momentAt(t);
    go(i, t - offsets[i]);
    log("storyline_seek", { to: Math.round(t), index: i });
  };
  const offsetAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * total;
  };
  const hoverMoment = hoverAt === null ? null : list[momentAt(hoverAt)];

  function fullscreen() {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else el.requestFullscreen?.();
  }

  function toggle(set: Set<string>, setter: (s: Set<string>) => void, key: string, on: string, off: string, m: StoryMoment) {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
    log(next.has(key) ? on : off, { segment_id: m.segment_id, chapter: m.chapter });
  }

  if (!list.length) {
    return (
      <div className="card">
        <p className="muted">Thank you for letting us know. We've hidden the moments you reported and flagged them for review.</p>
      </div>
    );
  }

  const contextMoment = context ? list.find((m) => keyOf(m) === context.key) : undefined;

  return (
    <div className="storyline">
      {warnings.length > 0 && (
        <p className="warning" role="note">
          <strong>Content note:</strong> {warnings.join(", ")}
        </p>
      )}
      <div className="storyline-grid">
        <div className="card storyline-main">
          <div className={open ? "clip-player" : "clip-player sl-waiting"} ref={wrap}>
              <div className="video">
                <div ref={host} />
                {!open && (
                  <button
                    type="button"
                    className="video-preview sl-poster"
                    onClick={() => start(0)}
                    style={{
                      backgroundImage: `linear-gradient(rgba(12, 20, 38, 0.55), rgba(12, 20, 38, 0.7)), url(https://i.ytimg.com/vi/${encodeURIComponent(list[0].video_id)}/hqdefault.jpg)`,
                    }}
                  >
                    <span className="play-circle" aria-hidden="true">▶</span>
                    <span><strong>Watch the storyline</strong></span>
                    <span className="video-preview-time">
                      {list.length} moments · {speakers} {speakers === 1 ? "speaker" : "speakers"} · {fmt(total)}
                    </span>
                  </button>
                )}
                {switching && cur && (
                  <div className="sl-switch" role="status">
                    <span className="sl-switch-chapter" style={{ color: CHAPTER_INFO[cur.chapter].color }}>
                      {CHAPTER_INFO[cur.chapter].label}
                    </span>
                    <strong>{cur.label}</strong>
                    <span>{idx > 0 && list[idx - 1].video_id !== cur.video_id ? "A different speaker: " : ""}{speakerOf(cur)}</span>
                  </div>
                )}
              </div>
              {open && <div className="yt-controls">
                <div
                  ref={bar}
                  className={`yt-bar${hoverAt !== null ? " hovering" : ""}`}
                  role="slider"
                  tabIndex={0}
                  aria-label="Position in storyline"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(total)}
                  aria-valuenow={Math.round(pos)}
                  aria-valuetext={`${fmt(pos)} of ${fmt(total)}${cur ? `, ${CHAPTER_INFO[cur.chapter].label}: ${cur.label}` : ""}`}
                  onPointerDown={(e) => {
                    dragging.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => setHoverAt(offsetAt(e.clientX))}
                  onPointerUp={(e) => {
                    if (!dragging.current) return;
                    dragging.current = false;
                    seekTo(offsetAt(e.clientX));
                  }}
                  onPointerLeave={() => !dragging.current && setHoverAt(null)}
                  onKeyDown={(e) => {
                    const step = { ArrowRight: 5, ArrowLeft: -5, ArrowUp: 5, ArrowDown: -5 }[e.key];
                    if (step !== undefined) seekTo(Math.max(0, Math.min(total - 1, pos + step)));
                    else if (e.key === "Home") seekTo(0);
                    else return;
                    e.preventDefault();
                  }}
                >
                  <div className="yt-chapters">
                    {list.map((m, i) => (
                      <div
                        key={keyOf(m)}
                        className={`yt-chapter${hoverMoment === m ? " hover" : ""}`}
                        style={{ flexGrow: durations[i], background: `${CHAPTER_INFO[m.chapter].color}55` }}
                      >
                        <div
                          className="yt-fill"
                          style={{
                            background: CHAPTER_INFO[m.chapter].color,
                            width: `${Math.max(0, Math.min(1, (pos - offsets[i]) / durations[i])) * 100}%`,
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="yt-thumb" style={{ left: `${(pos / total) * 100}%` }} />
                  {hoverAt !== null && hoverMoment && (
                    <div className="yt-tip" style={{ left: `clamp(80px, ${(hoverAt / total) * 100}%, calc(100% - 80px))` }}>
                      <span className="yt-tip-title">{hoverMoment.label}</span>
                      <span className="yt-tip-time">{speakerOf(hoverMoment).slice(0, 48)} · {fmt(hoverAt)}</span>
                    </div>
                  )}
                </div>
                <div className="sl-legend" aria-hidden="true">
                  {list.map((m, i) => (
                    <span key={keyOf(m)} style={{ flexGrow: durations[i] }}>
                      {i > 0 && list[i - 1].video_id !== m.video_id && <span className="sl-new">New speaker</span>}
                    </span>
                  ))}
                </div>
                <div className="yt-row">
                  <button type="button" className="clip-btn" onClick={togglePlay} aria-label={ended ? "Replay storyline" : playing ? "Pause" : "Play"}>
                    {ended ? "↺" : playing ? "❚❚" : "▶"}
                  </button>
                  <span className="clip-time">{fmt(pos)} / {fmt(total)}</span>
                  {cur && (
                    <span className="yt-chapter-name" aria-live="polite">
                      <span className="stage-dot" style={{ background: CHAPTER_INFO[cur.chapter].color }} /> {cur.label}
                    </span>
                  )}
                  <span className="yt-spacer" />
                  <button type="button" className="clip-btn" onClick={fullscreen} aria-label="Full screen">⛶</button>
                </div>
              </div>}
          </div>
          <p className="muted small sl-note">
            These moments come from {speakers === 1 ? "one video" : `${speakers} different videos`}, chosen for what you wrote and for the
            response above. Each one is a short part of a longer story: use “Watch the whole clip” to see it in context.
          </p>
        </div>

        <ol className="sl-moments">
          {list.map((m, i) => {
            const k = keyOf(m);
            const active = open && idx === i && !ended;
            const info = CHAPTER_INFO[m.chapter];
            return (
              <li key={k} className={`sl-moment${active ? " active" : ""}`} style={{ borderTopColor: info.color }}>
                {reporting === k ? (
                  <>
                    <p><strong>Report this moment as inappropriate or upsetting?</strong></p>
                    <div className="story-actions">
                      <button type="button" className="danger" onClick={() => {
                        setReporting(null);
                        setRemoved(new Set(removed).add(k));
                        log("story_report", { segment_id: m.segment_id, chapter: m.chapter });
                      }}>Yes, report it</button>
                      <button type="button" className="secondary" onClick={() => setReporting(null)}>Cancel</button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="sl-chapter" style={{ color: info.color }}>{i + 1}. {info.label}</span>
                    <button type="button" className="sl-title" onClick={() => {
                      start(i);
                      if (open) log("storyline_moment", { index: i, chapter: m.chapter, segment_id: m.segment_id });
                    }}>
                      <span aria-hidden="true">{active ? "▶ " : ""}</span>{m.label}
                    </button>
                    <span className="muted small">
                      {speakerOf(m)} · {fmt(m.end_seconds - m.start_seconds)}
                    </span>
                    <p className="sl-why">{m.why}</p>
                    {m.differs && <p className="sl-differs"><strong>Where it differs:</strong> {m.differs}</p>}
                    <div className="sl-actions">
                      <button type="button" className="link" onClick={() => {
                        player.current?.pauseVideo();
                        setContext({ key: k, n: Date.now() });
                        log("storyline_context_open", { segment_id: m.segment_id, chapter: m.chapter });
                      }}>Watch the whole clip</button>
                      <button type="button" className={`link${relate.has(k) ? " on" : ""}`} aria-pressed={relate.has(k)}
                        onClick={() => toggle(relate, setRelate, k, "story_relate", "story_unrelate", m)}>
                        {relate.has(k) ? "♥ I relate" : "♡ I relate"}
                      </button>
                      <button type="button" className={`link${notRelevant.has(k) ? " on" : ""}`} aria-pressed={notRelevant.has(k)}
                        onClick={() => toggle(notRelevant, setNotRelevant, k, "story_not_relevant", "story_relevant_undo", m)}>
                        {notRelevant.has(k) ? "✓ Not relevant" : "Not relevant"}
                      </button>
                      <button type="button" className="link" onClick={() => setReporting(k)}>⚑ Report</button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {contextMoment && (
        <section className="card sl-context">
          <div className="row between">
            <div>
              <h3>The whole clip: {speakerOf(contextMoment)}</h3>
              <span className="muted small">
                {contextMoment.channel} · {fmt(contextMoment.clip_start)}–{fmt(contextMoment.clip_end)} in the video ·
                the storyline moment is {fmt(contextMoment.start_seconds - contextMoment.clip_start)}–{fmt(contextMoment.end_seconds - contextMoment.clip_start)}
              </span>
            </div>
            <button type="button" className="secondary" onClick={() => setContext(null)}>Close</button>
          </div>
          <ClipPlayer
            key={context!.key}
            videoId={contextMoment.video_id}
            start={contextMoment.clip_start}
            end={contextMoment.clip_end}
            title={contextMoment.title}
            parts={[]}
            seek={{ t: contextMoment.clip_start, n: context!.n }}
            arc={contextMoment.arc}
            onEvent={(type, extra) => log(type, { segment_id: contextMoment.segment_id, context: true, ...extra })}
          />
          {(contextMoment.challenge || contextMoment.how_they_coped) && (
            <div className="story-context" style={{ marginTop: 12 }}>
              {contextMoment.challenge && <p><strong>Situation:</strong> {contextMoment.challenge}</p>}
              {contextMoment.how_they_coped && <p><strong>What helped them:</strong> {contextMoment.how_they_coped}</p>}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
