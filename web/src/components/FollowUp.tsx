import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import CrisisNotice from "./CrisisNotice";
import MicButton from "./MicButton";
import ToneChip from "./ToneChip";
import VoiceChat from "./VoiceChat";
import { logEvent, requestFollowUp, requestVideoBridge, speakReply } from "../lib/api";
import { setSupportPreference } from "../lib/session";
import { SHOW_SUPPORT_PICKER } from "../lib/features";
import { CHAPTER_INFO, MODE_INFO, TONE_INFO, type FollowUpKind, type FollowUpTurn, type StoryMoment, type Support, type VideoBridge } from "../types";

// DR2: after the response, the participant steers the conversation: ask a follow-up, add a thought, say it doesn't
// fit, or change the kind of help and tone. Replies are written by the AI and stored with the entry.
const MAX_TURNS = 8; // matches the server limit per thought
// Near the end of the conversation the AI explains the video storyline below: after this many of its replies, when
// they reach the follow-up limit, or when they ask ("Why these videos?").
const BRIDGE_AFTER_REPLIES = 3;
const momentKey = (ms: StoryMoment[]) => ms.map((m) => m.segment_id).join("|");

/** The explanation as plain text, for the conversation history the AI is sent later. */
function bridgeText(b: VideoBridge, ms: StoryMoment[]) {
  return [
    `About the videos below: ${b.intro}`,
    ...b.moments.map((x, i) => `Moment ${i + 1}${ms[i] ? ` (“${ms[i].label}”)` : ""}: ${x.relates} ${x.learn}`),
    b.takeaway,
  ].filter(Boolean).join(" ");
}
// A moment of silence, played on Send so the browser allows the spoken reply that follows.
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

type Quick = { label: string; kind: FollowUpKind; message: string; next?: Partial<Support> };

export default function FollowUp(props: {
  participantId: string;
  entryId: string | null;
  support: Support;
  onSupportChange: (s: Support) => void;
  /** The spoken voice chat; off in the text-only version, which keeps the typed (or dictated) follow-ups. */
  voiceChat?: boolean;
  /** The storyline moments on the page now (video version), which the AI explains near the end of the conversation. */
  stories?: StoryMoment[];
  /** Play storyline moment `i` (from the explanation). */
  onWatch?: (i: number) => void;
  /** Scroll to the video stories. */
  onShowVideos?: () => void;
}) {
  const voiceChat = props.voiceChat ?? true;
  const [turns, setTurns] = useState<FollowUpTurn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [voiceActive, setVoiceActive] = useState(false);
  const [speaking, setSpeaking] = useState(""); // the AI's words so far in the voice chat
  const [bridgeBusy, setBridgeBusy] = useState(false); // the video explanation is being written
  const [bridgeErr, setBridgeErr] = useState("");
  const threadRef = useRef<HTMLOListElement>(null);
  // Read-aloud: replies to a message they dictated with Speak are read out, like the voice chat; any reply can be.
  const dictated = useRef(false);
  const pendingTone = useRef<string | null>(null); // the tone of the dictated message (voice_tones id)
  const player = useRef<HTMLAudioElement | null>(null);
  const [reading, setReading] = useState<{ i: number; loading: boolean; failed?: boolean } | null>(null);
  const readSeq = useRef(0);

  // Browsers only let a page play sound that a click started, so the audio element is unlocked on Send.
  function unlockAudio() {
    if (!player.current) player.current = new Audio();
    const a = player.current;
    if (!a.src || a.ended || a.paused) {
      a.src = SILENCE;
      a.play().catch(() => undefined);
    }
  }

  // Stop reading aloud when they leave the page.
  useEffect(() => () => {
    player.current?.pause();
    window.speechSynthesis?.cancel();
  }, []);

  function stopReading() {
    readSeq.current++;
    player.current?.pause();
    window.speechSynthesis?.cancel();
    setReading(null);
  }

  async function readAloud(i: number, text: string, auto: boolean) {
    stopReading();
    const seq = readSeq.current;
    setReading({ i, loading: true });
    logEvent(props.participantId, props.entryId, "followup_read_aloud", { auto, index: i });
    let url: string | null = null;
    let failed = false;
    try {
      url = await speakReply(props.participantId, props.entryId, text);
    } catch (e) {
      failed = true; // the natural voice didn't load: say so rather than switch to the robotic browser voice
      console.warn("Read aloud failed:", e);
    }
    if (seq !== readSeq.current) return; // stopped, or another reply started, while this one loaded
    if (failed) {
      logEvent(props.participantId, props.entryId, "followup_read_aloud_failed", { index: i });
      setReading({ i, loading: false, failed: true });
      setTimeout(() => seq === readSeq.current && setReading(null), 3000);
      return;
    }
    setReading({ i, loading: false });
    const done = () => seq === readSeq.current && setReading(null);
    if (url) {
      if (!player.current) player.current = new Audio();
      const a = player.current;
      a.src = url;
      a.onended = () => {
        URL.revokeObjectURL(url!);
        done();
      };
      a.play().catch(done);
    } else if (window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(text);
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
    } else {
      done();
    }
  }
  const section = useRef<HTMLElement>(null);

  // Follow the conversation: keep the newest message in view, inside the thread and on the page.
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns.length, busy, speaking, bridgeBusy]);
  useEffect(() => {
    if (!turns.length) return;
    const box = section.current?.getBoundingClientRect();
    // Only if the bottom of the section has gone below the screen, so the page never jumps while they read above.
    if (box && box.bottom > window.innerHeight && box.top < window.innerHeight) {
      window.scrollBy({ top: Math.min(box.bottom - window.innerHeight + 16, Math.max(0, box.top - 16)), behavior: "smooth" });
    }
  }, [turns.length]);
  const { support } = props;
  const sent = turns.filter((t) => t.role === "user").length;
  const atLimit = sent >= MAX_TURNS;

  // ---- the video explanation
  const stories = props.stories ?? [];
  const storiesKey = momentKey(stories);
  const lastBridge = [...turns].reverse().find((t) => t.bridge)?.bridge;
  const explained = !!lastBridge && momentKey(lastBridge.moments) === storiesKey;
  const crisis = turns.some((t) => t.crisis);
  const replies = turns.filter((t) => t.role === "assistant" && !t.crisis && !t.bridge).length;
  const autoTried = useRef(false);
  const bridgeRef = useRef<HTMLDivElement>(null);

  async function explainVideos(auto: boolean) {
    if (!stories.length || bridgeBusy || crisis || explained) return;
    const moments = stories;
    setBridgeBusy(true);
    setBridgeErr("");
    logEvent(props.participantId, props.entryId, "video_bridge_request", {
      auto, replies, again: !!lastBridge, segments: moments.map((m) => m.segment_id),
    });
    try {
      const r = await requestVideoBridge({ participant_id: props.participantId, entry_id: props.entryId, support, history: turns, moments });
      if (r.crisis) setTurns((cur) => [...cur, { role: "assistant", content: "", crisis: true }]);
      else if (r.bridge) {
        const b = r.bridge;
        setTurns((cur) => [...cur, { role: "assistant", content: bridgeText(b, moments), bridge: { data: b, moments } }]);
        if (!auto) requestAnimationFrame(() => bridgeRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }
    } catch (e) {
      setBridgeErr(e instanceof Error ? e.message : "The videos couldn't be explained just now.");
    } finally {
      setBridgeBusy(false);
    }
  }

  // Around the end of the conversation: after a few replies, or once they reach the follow-up limit. Once only; after
  // "Show another video" they can ask again from the card.
  useEffect(() => {
    if (autoTried.current || lastBridge || busy || voiceActive || !stories.length) return;
    if (replies >= BRIDGE_AFTER_REPLIES || atLimit) {
      autoTried.current = true;
      void explainVideos(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replies, atLimit, busy, voiceActive, storiesKey]);

  const quick: Quick[] = [
    ...(support.tone !== "gentle" ? [{ label: "Say it more gently", kind: "restyle" as const, message: "Could you say that more gently?", next: { tone: "gentle" as const } }] : []),
    ...(support.tone !== "direct" ? [{ label: "Be more direct", kind: "restyle" as const, message: "Could you be more direct with me?", next: { tone: "direct" as const } }] : []),
    ...(support.mode !== "listen" ? [{ label: "I just want to be heard", kind: "restyle" as const, message: "I don't want advice right now. I just want to feel heard.", next: { mode: "listen" as const } }] : []),
    { label: "This doesn't fit my situation", kind: "not_fit", message: "That doesn't really fit my situation." },
    { label: "What could I do next?", kind: "next_step", message: "What could I do next?" },
  ];

  async function send(message: string, kind: FollowUpKind, next?: Partial<Support>) {
    if (!message.trim() || busy || atLimit || voiceActive) return;
    const spoken = dictated.current && kind === "message";
    dictated.current = false;
    const voice_tone = spoken ? pendingTone.current : null;
    pendingTone.current = null;
    if (spoken) unlockAudio();
    stopReading();
    const style = next ? { ...support, ...next } : support;
    if (next) {
      props.onSupportChange(style);
      setSupportPreference(style);
    }
    const history = turns;
    setTurns([...history, { role: "user", content: message.trim(), kind }]);
    setText("");
    setBusy(true);
    setErr("");
    logEvent(props.participantId, props.entryId, "followup_send", { kind, mode: style.mode, tone: style.tone, n: sent + 1 });
    try {
      const r = await requestFollowUp({
        participant_id: props.participantId, entry_id: props.entryId, message: message.trim(), kind, support: style, history,
        voice_tone,
      });
      setTurns((cur) => [...cur, r.crisis ? { role: "assistant", content: "", crisis: true } : { role: "assistant", content: r.reply ?? "" }]);
      // They spoke their message: answer out loud too.
      if (spoken && !r.crisis && r.reply) void readAloud(history.length + 1, r.reply, true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not send your message.");
      setTurns(history); // let them try again
      setText(message);
    } finally {
      setBusy(false);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(text, "message");
    }
  }

  const disabled = atLimit || voiceActive;
  return (
    <section className="card follow-up" aria-labelledby="follow-up-title" ref={section}>
      <div className="reframe-head">
        <div>
          <h2 id="follow-up-title">Keep talking it through</h2>
          <p className="muted small fu-sub">
            {voiceChat ? "Optional. Talk it out loud, or type a question or anything it missed." : "Optional. Type a question or anything it missed."}
          </p>
        </div>
        {SHOW_SUPPORT_PICKER && (
          <span className="muted small">Responding as: {MODE_INFO[support.mode].label} · {TONE_INFO[support.tone].label}</span>
        )}
      </div>

      <div className={voiceChat ? "fu-grid" : "fu-grid single"}>
        {voiceChat && <VoiceChat
          participantId={props.participantId}
          entryId={props.entryId}
          support={support}
          history={turns}
          onActive={(on) => {
            if (on) stopReading();
            setVoiceActive(on);
          }}
          onTurn={(t) => setTurns((cur) => [...cur, t])}
          onTurnTone={(key, tone) => setTurns((cur) => cur.map((t) => (t.key === key ? { ...t, tone } : t)))}
          onPartial={setSpeaking}
          onCrisis={() => setTurns((cur) => [...cur, { role: "assistant", content: "", crisis: true }])}
        />}

        <div className="fu-chat">
          {turns.length > 0 || speaking ? (
            <ol className="thread" aria-live="polite" ref={threadRef}>
              {turns.map((t, i) =>
                t.crisis ? (
                  <li key={i} className="thread-crisis"><CrisisNotice /></li>
                ) : t.bridge ? (
                  <li key={i} className="bubble ai">
                    <span className="bubble-who">AI</span>
                    <p>
                      {t.bridge === lastBridge
                        ? "Before you go on, I've written below why the videos on this page were suggested for you and what you could take from each. "
                        : "I explained an earlier set of videos here. "}
                      {t.bridge === lastBridge && (
                        <button type="button" className="link bridge-jump" onClick={() => bridgeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                          Read it ↓
                        </button>
                      )}
                    </p>
                  </li>
                ) : (
                  <li key={i} className={t.role === "user" ? "bubble you" : "bubble ai"}>
                    <span className="bubble-who">
                      {t.role === "user" ? "You" : "AI"}{t.voice ? " · spoken" : ""}
                      {t.role === "assistant" && !t.voice && (
                        <button type="button" className="bubble-listen" disabled={voiceActive}
                          aria-label={reading?.i === i ? "Stop reading aloud" : "Read this reply aloud"}
                          onClick={() => (reading?.i === i ? stopReading() : readAloud(i, t.content, false))}>
                          {reading?.i === i ? (reading.failed ? "Couldn't read aloud" : reading.loading ? "Loading…" : "■ Stop") : "🔊 Listen"}
                        </button>
                      )}
                    </span>
                    <p>{t.content}</p>
                    {t.tone?.label && (
                      <ToneChip participantId={props.participantId} entryId={props.entryId} field="voice_chat" tone={t.tone} compact />
                    )}
                  </li>
                ),
              )}
              {busy && <li className="bubble ai pending"><span className="bubble-who">AI</span><p>Thinking…</p></li>}
              {bridgeBusy && (
                <li className="bubble ai pending"><span className="bubble-who">AI</span><p>Looking at how the videos below relate to you…</p></li>
              )}
              {speaking && (
                <li className="bubble ai live" aria-live="off">
                  <span className="bubble-who">AI · speaking</span>
                  <p>{speaking}</p>
                </li>
              )}
            </ol>
          ) : (
            <p className="fu-empty">{voiceChat ? "Or write here. " : ""}Try one of these to start:</p>
          )}

          <div className="fu-suggestions" role="group" aria-label="Quick replies">
            {quick.map((q) => (
              <button key={q.label} type="button" className="fu-pill" disabled={busy || disabled} onClick={() => send(q.message, q.kind, q.next)}>
                {q.label}
              </button>
            ))}
            {stories.length > 0 && !explained && !crisis && (
              <button type="button" className="fu-pill fu-pill-videos" disabled={busy || bridgeBusy || voiceActive} onClick={() => void explainVideos(false)}>
                Why these videos?
              </button>
            )}
          </div>

          <div className={disabled ? "fu-composer disabled" : "fu-composer"}>
            <textarea rows={2} maxLength={1000} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
              aria-label="Your follow-up"
              placeholder={atLimit ? "You've reached the follow-up limit for this thought." : voiceActive ? "The voice chat is on…" : "Type a follow-up or add a thought…"} />
            <div className="fu-actions">
              <MicButton participantId={props.participantId} field="follow_up" disabled={disabled} entryId={props.entryId}
                onTone={(id) => (pendingTone.current = id)}
                onText={(t) => {
                  dictated.current = true;
                  setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t));
                }} />
              <button type="button" className="fu-send" onClick={() => send(text, "message")} disabled={busy || disabled || !text.trim()}>
                {busy ? "Sending…" : "Send"}
              </button>
            </div>
          </div>
          <span className="fu-hint">Enter to send · Shift+Enter for a new line</span>
          {err && <p className="error">{err}</p>}
          {bridgeErr && <p className="error">{bridgeErr}</p>}
        </div>
      </div>

      {lastBridge && (
        <div className="bridge" ref={bridgeRef}>
          <BridgeCard
            bridge={lastBridge.data}
            moments={lastBridge.moments}
            current={explained}
            busy={bridgeBusy}
            onWatch={(n) => {
              logEvent(props.participantId, props.entryId, "video_bridge_watch", { index: n, segment_id: lastBridge.moments[n]?.segment_id });
              props.onWatch?.(n);
            }}
            onShowVideos={() => {
              logEvent(props.participantId, props.entryId, "video_bridge_go");
              props.onShowVideos?.();
            }}
            onExplainAgain={() => void explainVideos(false)}
          />
        </div>
      )}
    </section>
  );
}

/** The AI's explanation of the video storyline: why it is here, and for each moment how it relates and what to take. */
function BridgeCard(props: {
  bridge: VideoBridge;
  moments: StoryMoment[];
  /** These are still the moments on the page (not swapped away since). */
  current: boolean;
  busy: boolean;
  onWatch: (i: number) => void;
  onShowVideos: () => void;
  onExplainAgain: () => void;
}) {
  const { bridge, moments } = props;
  return (
    <>
      <span className="bridge-who">From the AI · about the videos below</span>
      <h3 className="bridge-title">Why these videos are here for you</h3>
      <p className="bridge-intro">{bridge.intro}</p>
      <ol className="bridge-moments">
        {bridge.moments.map((x, i) => {
          const m = moments[i];
          if (!m) return null;
          const info = CHAPTER_INFO[m.chapter];
          return (
            <li key={m.segment_id + i} style={{ borderTopColor: info.color }}>
              <span className="bridge-chapter" style={{ color: info.color }}>{i + 1}. {info.label}</span>
              <strong className="bridge-label">{m.label}</strong>
              <p><span className="bridge-k">How it relates to you:</span> {x.relates}</p>
              <p><span className="bridge-k">What you can take from it:</span> {x.learn}</p>
              {props.current && (
                <button type="button" className="link bridge-watch" onClick={() => props.onWatch(i)}>▶ Watch this moment</button>
              )}
            </li>
          );
        })}
      </ol>
      {bridge.takeaway && <p className="bridge-takeaway">{bridge.takeaway}</p>}
      {props.current ? (
        <button type="button" className="secondary bridge-go" onClick={props.onShowVideos}>Go to the videos ↓</button>
      ) : (
        <p className="muted small bridge-changed">
          You've swapped in other videos since this was written.{" "}
          <button type="button" className="link" disabled={props.busy} onClick={props.onExplainAgain}>
            {props.busy ? "Explaining…" : "Explain the new videos"}
          </button>
        </p>
      )}
    </>
  );
}
