import { useEffect, useRef, useState } from "react";
import { analyzeTone, logEvent, transcribeAudio, type ToneResult, type ToneSource } from "../lib/api";
import ToneChip from "./ToneChip";
import { ProsodyMeter, toWav } from "../lib/prosody";
import { getMic, micErrorMessage, Recorder, voiceSupported } from "../lib/voice";

// Speak-to-type: record, then the words are added to the text box, where they can be edited before anything is sent.
// The tone of voice is measured too (lib/prosody.ts in the browser, plus an AI label from the recording); the label is
// shown under the button, where they can say whether it's right, and the AI gets it as a soft hint.
const MAX_SECONDS = 120;

export default function MicButton(props: {
  participantId: string;
  /** Where it is used, for the event log (e.g. "thought"). */
  field: string;
  disabled?: boolean;
  onText: (text: string) => void;
  /** The entry this is about, when there is one yet. */
  entryId?: string | null;
  /** The stored tone (voice_tones id) of this recording, once known. */
  onTone?: (id: string | null) => void;
}) {
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [err, setErr] = useState("");
  const rec = useRef<Recorder | null>(null);
  const meter = useRef<ProsodyMeter | null>(null);
  const started = useRef(0);
  const [tone, setTone] = useState<ToneResult | null>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const t = window.setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS) stop();
    }, 250);
    return () => window.clearInterval(t);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  // Release the microphone if the page changes mid-recording.
  useEffect(() => () => {
    void rec.current?.stop();
    meter.current?.stop();
  }, []);

  if (!voiceSupported()) return null;

  async function start() {
    setErr("");
    try {
      const stream = await getMic();
      rec.current = new Recorder(stream);
      try {
        meter.current = new ProsodyMeter(stream);
      } catch {
        meter.current = null; // the measures are optional
      }
      setTone(null);
      started.current = Date.now();
      setSeconds(0);
      setState("recording");
    } catch (e) {
      setErr(micErrorMessage(e));
    }
  }

  async function stop() {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    const m = meter.current;
    meter.current = null;
    m?.stop();
    const blob = await r.stop();
    const secs = Math.round((Date.now() - started.current) / 1000);
    setState("transcribing");
    try {
      const text = (await transcribeAudio(props.participantId, blob)).trim();
      if (text) {
        props.onText(text);
        void measureTone(blob, m, text);
      }
      else setErr("I couldn't hear any words. Try again a little closer to the microphone.");
      logEvent(props.participantId, null, "voice_dictation", { field: props.field, seconds: secs, ok: !!text });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not turn that into text.");
      logEvent(props.participantId, null, "voice_dictation", { field: props.field, seconds: secs, ok: false });
    } finally {
      setState("idle");
    }
  }

  // In the background, so the words appear at once: the features, a WAV for the tone label, then the label.
  async function measureTone(blob: Blob, m: ProsodyMeter | null, text: string) {
    const source = (["situation", "thought", "rewrite", "follow_up"] as ToneSource[]).find((x) => x === props.field);
    if (!source) return;
    try {
      const features = m?.summary(0, Infinity, text.split(/\s+/).filter(Boolean).length) ?? null;
      const wav = await toWav(blob).catch(() => null);
      const t = await analyzeTone({ participant_id: props.participantId, source, entry_id: props.entryId ?? null, features, audio: wav });
      props.onTone?.(t.id);
      if (t.label) {
        setTone(t);
        logEvent(props.participantId, props.entryId ?? null, "voice_tone_shown", { field: props.field, label: t.label, confidence: t.confidence });
      }
    } catch (e) {
      console.warn("tone failed:", e);
    }
  }

  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <span className="mic">
      {state === "recording" ? (
        <button type="button" className="mic-btn recording" onClick={stop} aria-label="Stop recording and add the words">
          <span className="rec-dot" aria-hidden="true" /> Stop · {mmss}
        </button>
      ) : (
        <button type="button" className="mic-btn" onClick={start} disabled={props.disabled || state === "transcribing"}
          aria-label="Speak instead of typing" title="Speak instead of typing. The words appear in the box for you to edit.">
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0M12 17v5" />
          </svg>
          {state === "transcribing" ? "Turning into text…" : "Speak"}
        </button>
      )}
      {err && <span className="mic-err small" role="alert">{err}</span>}
      {tone?.label && (
        <ToneChip participantId={props.participantId} entryId={props.entryId ?? null} field={props.field} tone={tone} />
      )}
    </span>
  );
}
