import { useEffect, useRef, useState } from "react";
import { analyzeTone, localPreview, logEvent, saveVoiceTurn, startVoiceSession } from "../lib/api";
import { ProsodyMeter } from "../lib/prosody";
import { connectRealtime, getMic, liveVoiceSupported, micErrorMessage, type RealtimeCall, type RealtimeEvent } from "../lib/voice";
import type { FollowUpTurn, Support } from "../types";

// "Talk it through": a live spoken conversation about this thought (OpenAI Realtime over WebRTC). The participant can
// pause to think and interrupt; finished turns appear in the follow-up thread and are saved as transcripts.
const MAX_SECONDS = 2 * 60;
// About 20 seconds before the limit the AI is asked to close; if the AI or the participant is still speaking at the
// limit, they get a few seconds more to finish instead of being cut off.
const WRAP_UP_AT = MAX_SECONDS - 20;
// At the limit, a reply already under way is let finish (a story can take 30-45 s), up to this long.
const GRACE_SECONDS = 45;
// Talking over the AI stops it only after this long, so a cough, an "mm-hm" or echo from the speakers doesn't cut it off.
const INTERRUPT_AFTER_MS = 1200;
const WRAP_UP = "About 20 seconds are left. Close now as your instructions describe: warm, with no question, and pointing to the next-step video if there is one.";
// Halfway, a quiet note so the story isn't squeezed out by listening. It never starts a reply: the AI uses it at its
// next turn, after the participant has finished speaking.
const HALFWAY_AT = MAX_SECONDS / 2;
const HALFWAY = "It's halfway through the conversation. At your next turn, once they've finished speaking, reflect back what you've heard and move toward the story and the case for a fairer view, using what they've told you so far. Don't ask questions to fill gaps.";

type Status = "idle" | "connecting" | "listening" | "speaking" | "ended";

export default function VoiceChat(props: {
  participantId: string;
  entryId: string | null;
  support: Support;
  history: FollowUpTurn[];
  onTurn: (t: FollowUpTurn) => void;
  /** The tone of a spoken turn (by its key), once labelled. */
  onTurnTone?: (key: string, tone: NonNullable<FollowUpTurn["tone"]>) => void;
  /** The AI's words so far while it is speaking ("" when it isn't). */
  onPartial?: (text: string) => void;
  onCrisis: () => void;
  onActive: (active: boolean) => void;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [seconds, setSeconds] = useState(0);
  const [err, setErr] = useState("");
  const call = useRef<RealtimeCall | null>(null);
  const voiceId = useRef<string | null>(null);
  const started = useRef(0);
  // Transcript saves go one at a time, so turns are appended in order.
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const ending = useRef(false);
  const wrappedUp = useRef(false);
  const halfway = useRef(false);
  const userTalking = useRef(false);
  const interruptTimer = useRef<number | null>(null);
  // Tone of voice per participant turn: features measured in the browser from when they start speaking to when they
  // stop (the realtime model hears the voice itself; no audio is kept here).
  const meter = useRef<ProsodyMeter | null>(null);
  const turnStart = useRef(0);
  const spans = useRef<{ from: number; to: number }[]>([]);
  const partial = useRef("");
  const statusNow = useRef<Status>("idle");
  statusNow.current = status;

  const live = status === "connecting" || status === "listening" || status === "speaking";

  useEffect(() => {
    if (status !== "listening" && status !== "speaking") return;
    const t = window.setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(Math.min(s, MAX_SECONDS));
      if (s >= HALFWAY_AT && !halfway.current && call.current) {
        halfway.current = true;
        call.current.send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text: HALFWAY }] } });
      }
      if (s >= WRAP_UP_AT && !wrappedUp.current && call.current) {
        wrappedUp.current = true;
        call.current.send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text: WRAP_UP }] } });
        // If nobody is talking, ask it to close now; otherwise it closes at its next turn, never over the participant.
        if (statusNow.current !== "speaking" && !userTalking.current) call.current.send({ type: "response.create" });
      }
      // At the limit, let whoever is talking finish (up to GRACE_SECONDS) rather than hanging up mid-sentence.
      const someoneTalking = statusNow.current === "speaking" || userTalking.current;
      if (s >= MAX_SECONDS && (!someoneTalking || s >= MAX_SECONDS + GRACE_SECONDS)) end("time_limit");
      else if (s >= MAX_SECONDS) setSeconds(MAX_SECONDS); // the bar stays full while the last reply finishes
    }, 500);
    return () => window.clearInterval(t);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hang up if the participant leaves the page mid-conversation.
  useEffect(() => () => end("left_page"), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!liveVoiceSupported()) return null;

  function save(role: "user" | "assistant", text: string) {
    const id = voiceId.current;
    if (!id) return;
    saving.current = saving.current.then(async () => {
      const r = await saveVoiceTurn({ participant_id: props.participantId, voice_id: id, role, text });
      if (r.crisis) {
        end("safety");
        props.onCrisis();
      }
    });
  }

  function onEvent(e: RealtimeEvent) {
    switch (e.type) {
      case "input_audio_buffer.speech_started":
        userTalking.current = true;
        turnStart.current = (meter.current?.now() ?? 0) - 300; // the event arrives a little after they start
        if (statusNow.current === "speaking") {
          // Over the AI: stop it only if they keep talking (a real interruption), not for a brief sound.
          if (interruptTimer.current) window.clearTimeout(interruptTimer.current);
          interruptTimer.current = window.setTimeout(() => {
            interruptTimer.current = null;
            if (!userTalking.current || !call.current) return;
            call.current.send({ type: "response.cancel" });
            call.current.send({ type: "output_audio_buffer.clear" });
            setStatus("listening");
          }, INTERRUPT_AFTER_MS);
        } else {
          setStatus("listening");
        }
        break;
      case "input_audio_buffer.speech_stopped":
        userTalking.current = false;
        if (meter.current) spans.current.push({ from: turnStart.current, to: meter.current.now() });
        if (interruptTimer.current) {
          window.clearTimeout(interruptTimer.current);
          interruptTimer.current = null;
        }
        break;
      case "output_audio_buffer.started":
      case "response.output_audio.delta":
        setStatus("speaking");
        break;
      case "output_audio_buffer.stopped":
      case "output_audio_buffer.cleared":
        setStatus("listening");
        break;
      case "conversation.item.input_audio_transcription.completed": {
        const text = (e.transcript ?? "").trim();
        const span = spans.current.shift();
        if (text) {
          const key = `v${Date.now()}`;
          props.onTurn({ role: "user", content: text, voice: true, key });
          save("user", text);
          // Its tone: the features, plus this turn's audio (held in memory only) for the label shown on the bubble.
          const features = span && meter.current?.summary(span.from, span.to, text.split(/\s+/).filter(Boolean).length);
          const audio = span ? meter.current?.wav(span.from, span.to + 300) ?? null : null;
          if (features && voiceId.current) {
            void analyzeTone({ participant_id: props.participantId, source: "voice_chat", entry_id: props.entryId, voice_id: voiceId.current, features, audio })
              .then((t) => t.label && props.onTurnTone?.(key, t))
              .catch(() => undefined);
          }
        }
        break;
      }
      case "response.output_audio_transcript.delta":
        partial.current += e.delta ?? "";
        props.onPartial?.(partial.current);
        break;
      case "response.output_audio_transcript.done": {
        partial.current = "";
        props.onPartial?.("");
        const text = (e.transcript ?? "").trim();
        if (text) {
          props.onTurn({ role: "assistant", content: text, voice: true });
          save("assistant", text);
        }
        break;
      }
      case "error":
        console.warn("voice error event:", e.error?.message);
        break;
    }
  }

  async function start() {
    setErr("");
    ending.current = false;
    wrappedUp.current = false;
    halfway.current = false;
    userTalking.current = false;
    setStatus("connecting");
    props.onActive(true);
    // The microphone and the session at the same time: one after the other made the start feel slow.
    const session = startVoiceSession({
      participant_id: props.participantId, entry_id: props.entryId, support: props.support, history: props.history,
    });
    let mic: MediaStream;
    try {
      mic = await getMic();
    } catch (e) {
      setErr(micErrorMessage(e));
      setStatus("idle");
      props.onActive(false);
      // Close the session the server opened (it still counts toward this thought's limit of voice sessions).
      session.then((s) => saveVoiceTurn({ participant_id: props.participantId, voice_id: s.voice_id, seconds: 0, end: true })).catch(() => undefined);
      return;
    }
    try {
      const s = await session;
      voiceId.current = s.voice_id;
      call.current = await connectRealtime(s.token, mic, onEvent);
      spans.current = [];
      try {
        meter.current = new ProsodyMeter(mic, true);
      } catch {
        meter.current = null; // the measures are optional
      }
      started.current = Date.now();
      setSeconds(0);
      setStatus("listening");
      call.current.send({ type: "response.create" }); // the AI opens with a short greeting
      logEvent(props.participantId, props.entryId, "voice_start", { mode: props.support.mode, tone: props.support.tone });
    } catch (e) {
      mic.getTracks().forEach((t) => t.stop());
      setErr(e instanceof Error ? e.message : "Could not start the voice conversation.");
      setStatus("idle");
      props.onActive(false);
      if (voiceId.current) {
        saveVoiceTurn({ participant_id: props.participantId, voice_id: voiceId.current, seconds: 0, end: true });
        voiceId.current = null;
      }
    }
  }

  function end(reason: string) {
    if (ending.current || !call.current) return;
    ending.current = true;
    if (interruptTimer.current) window.clearTimeout(interruptTimer.current);
    interruptTimer.current = null;
    meter.current?.stop();
    meter.current = null;
    call.current.close();
    // Ended mid-sentence: keep what the AI had said so far.
    const cut = partial.current.trim();
    partial.current = "";
    props.onPartial?.("");
    if (cut) {
      props.onTurn({ role: "assistant", content: `${cut}…`, voice: true });
      save("assistant", `${cut}…`);
    }
    call.current = null;
    const secs = Math.round((Date.now() - started.current) / 1000);
    const id = voiceId.current;
    if (id) saving.current = saving.current.then(() => saveVoiceTurn({ participant_id: props.participantId, voice_id: id, seconds: secs, end: true }));
    voiceId.current = null;
    setStatus("ended");
    props.onActive(false);
    logEvent(props.participantId, props.entryId, "voice_end", { reason, seconds: secs });
  }

  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const mic = (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0M12 17v5" />
    </svg>
  );
  return (
    <div className={live ? "voice-card live" : "voice-card"}>
      {live ? (
        <div className="voice-live" role="status">
          <span className={`voice-orb ${status}`} aria-hidden="true" />
          <span className="voice-state">
            {status === "connecting" ? "Connecting…" : status === "speaking" ? "Speaking… you can interrupt" : "Listening… take your time"}
          </span>
          <div className="voice-progress" aria-hidden="true">
            <div style={{ width: `${Math.min(100, (seconds / MAX_SECONDS) * 100)}%` }} />
          </div>
          <span className="muted small">{mmss(seconds)} of {mmss(MAX_SECONDS)}</span>
          <button type="button" className="danger btn-sm" onClick={() => end("user")}>End conversation</button>
        </div>
      ) : (
        <>
          <span className="voice-icon">{mic}</span>
          <strong className="voice-title">Talk it through out loud</strong>
          <span className="voice-desc">
            A {MAX_SECONDS / 60}-minute voice chat. Tell it what's on your mind; it listens and shares a short, encouraging story.
          </span>
          <button type="button" onClick={start} disabled={localPreview}>
            {status === "ended" ? "Talk again" : "Start talking"}
          </button>
          <span className="voice-privacy">
            {localPreview
              ? "Needs the study server, so it's off in preview mode."
              : "Your voice goes straight to OpenAI. The transcript is saved for the study; the audio isn't."}
          </span>
        </>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}
