import { useEffect, useRef, useState } from "react";
import { localPreview, logEvent, saveVoiceTurn, startVoiceSession } from "../lib/api";
import { connectRealtime, getMic, liveVoiceSupported, micErrorMessage, type RealtimeCall, type RealtimeEvent } from "../lib/voice";
import type { FollowUpTurn, Support } from "../types";

// "Talk it through": a live spoken conversation about this thought (OpenAI Realtime over WebRTC). The participant can
// pause to think and interrupt; finished turns appear in the follow-up thread and are saved as transcripts.
const MAX_SECONDS = 5 * 60;

type Status = "idle" | "connecting" | "listening" | "speaking" | "ended";

export default function VoiceChat(props: {
  participantId: string;
  entryId: string | null;
  support: Support;
  history: FollowUpTurn[];
  onTurn: (t: FollowUpTurn) => void;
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

  const live = status === "connecting" || status === "listening" || status === "speaking";

  useEffect(() => {
    if (status !== "listening" && status !== "speaking") return;
    const t = window.setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS) end("time_limit");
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
        setStatus("listening");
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
        if (text) {
          props.onTurn({ role: "user", content: text, voice: true });
          save("user", text);
        }
        break;
      }
      case "response.output_audio_transcript.done": {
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
    let mic: MediaStream;
    try {
      mic = await getMic(); // ask for the microphone first, so a refusal doesn't open a session
    } catch (e) {
      setErr(micErrorMessage(e));
      return;
    }
    setStatus("connecting");
    props.onActive(true);
    try {
      const s = await startVoiceSession({
        participant_id: props.participantId, entry_id: props.entryId, support: props.support, history: props.history,
      });
      voiceId.current = s.voice_id;
      call.current = await connectRealtime(s.token, mic, onEvent);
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
    call.current.close();
    call.current = null;
    const secs = Math.round((Date.now() - started.current) / 1000);
    const id = voiceId.current;
    if (id) saving.current = saving.current.then(() => saveVoiceTurn({ participant_id: props.participantId, voice_id: id, seconds: secs, end: true }));
    voiceId.current = null;
    setStatus("ended");
    props.onActive(false);
    logEvent(props.participantId, props.entryId, "voice_end", { reason, seconds: secs });
  }

  if (localPreview) {
    return <p className="voice-note small muted">The voice conversation needs the study server, so it's off in preview mode.</p>;
  }

  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return (
    <div className={live ? "voice-chat live" : "voice-chat"}>
      {live ? (
        <div className="voice-live" role="status">
          <span className={`voice-orb ${status}`} aria-hidden="true" />
          <span className="voice-state">
            {status === "connecting" ? "Connecting…" : status === "speaking" ? "Speaking… (you can interrupt)" : "Listening… take your time"}
          </span>
          <span className="muted small">{mmss(seconds)} / {mmss(MAX_SECONDS)}</span>
          <button type="button" className="danger btn-sm" onClick={() => end("user")}>End conversation</button>
        </div>
      ) : (
        <div className="voice-start">
          <button type="button" className="secondary" onClick={start}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6, verticalAlign: "-3px" }}>
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0M12 17v5" />
            </svg>
            {status === "ended" ? "Talk again" : "Talk it through out loud"}
          </button>
          <span className="small muted">
            A live spoken conversation, up to {MAX_SECONDS / 60} minutes. Your voice goes straight to OpenAI; the transcript is
            saved for the study, the audio isn't.
          </span>
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}
