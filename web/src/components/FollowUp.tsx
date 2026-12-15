import { useState, type KeyboardEvent } from "react";
import CrisisNotice from "./CrisisNotice";
import MicButton from "./MicButton";
import VoiceChat from "./VoiceChat";
import { logEvent, requestFollowUp } from "../lib/api";
import { setSupportPreference } from "../lib/session";
import { MODE_INFO, TONE_INFO, type FollowUpKind, type FollowUpTurn, type Support } from "../types";

// DR2: after the response, the participant steers the conversation: ask a follow-up, add a thought, say it doesn't
// fit, or change the kind of help and tone. Replies are written by the AI and stored with the entry.
const MAX_TURNS = 8; // matches the server limit per thought

type Quick = { label: string; kind: FollowUpKind; message: string; next?: Partial<Support> };

export default function FollowUp(props: {
  participantId: string;
  entryId: string | null;
  support: Support;
  onSupportChange: (s: Support) => void;
}) {
  const [turns, setTurns] = useState<FollowUpTurn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [voiceActive, setVoiceActive] = useState(false);
  const { support } = props;
  const sent = turns.filter((t) => t.role === "user").length;
  const atLimit = sent >= MAX_TURNS;

  const quick: Quick[] = [
    ...(support.tone !== "gentle" ? [{ label: "Say it more gently", kind: "restyle" as const, message: "Could you say that more gently?", next: { tone: "gentle" as const } }] : []),
    ...(support.tone !== "direct" ? [{ label: "Be more direct", kind: "restyle" as const, message: "Could you be more direct with me?", next: { tone: "direct" as const } }] : []),
    ...(support.mode !== "listen" ? [{ label: "I just want to be heard", kind: "restyle" as const, message: "I don't want advice right now. I just want to feel heard.", next: { mode: "listen" as const } }] : []),
    { label: "This doesn't fit my situation", kind: "not_fit", message: "That doesn't really fit my situation." },
    { label: "What could I do next?", kind: "next_step", message: "What could I do next?" },
  ];

  async function send(message: string, kind: FollowUpKind, next?: Partial<Support>) {
    if (!message.trim() || busy || atLimit || voiceActive) return;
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
      });
      setTurns((cur) => [...cur, r.crisis ? { role: "assistant", content: "", crisis: true } : { role: "assistant", content: r.reply ?? "" }]);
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

  return (
    <section className="card follow-up" aria-labelledby="follow-up-title">
      <div className="reframe-head">
        <h2 id="follow-up-title">Keep talking it through</h2>
        <span className="muted small">
          Responding as: {MODE_INFO[support.mode].label} · {TONE_INFO[support.tone].label}
        </span>
      </div>
      <p className="muted small">Ask a question, add something it missed, or change how it responds, by typing or out loud. Optional.</p>

      <VoiceChat
        participantId={props.participantId}
        entryId={props.entryId}
        support={support}
        history={turns}
        onActive={setVoiceActive}
        onTurn={(t) => setTurns((cur) => [...cur, t])}
        onCrisis={() => setTurns((cur) => [...cur, { role: "assistant", content: "", crisis: true }])}
      />

      {turns.length > 0 && (
        <ol className="thread" aria-live="polite">
          {turns.map((t, i) =>
            t.crisis ? (
              <li key={i} className="thread-crisis"><CrisisNotice /></li>
            ) : (
              <li key={i} className={t.role === "user" ? "bubble you" : "bubble ai"}>
                <span className="bubble-who">{t.role === "user" ? "You" : "AI"}{t.voice ? " · spoken" : ""}</span>
                <p>{t.content}</p>
              </li>
            ),
          )}
          {busy && <li className="bubble ai pending"><span className="bubble-who">AI</span><p>Thinking…</p></li>}
        </ol>
      )}

      <div className="emotion-chips quick-replies" role="group" aria-label="Quick replies">
        {quick.map((q) => (
          <button key={q.label} type="button" className="emotion-chip" disabled={busy || atLimit || voiceActive} onClick={() => send(q.message, q.kind, q.next)}>
            {q.label}
          </button>
        ))}
      </div>

      <div className="follow-up-input">
        <textarea rows={2} maxLength={1000} value={text} disabled={atLimit || voiceActive} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
          aria-label="Your follow-up" placeholder={atLimit ? "You've reached the follow-up limit for this thought." : "Type a follow-up or add a thought…"} />
        <div className="follow-up-send">
          <MicButton participantId={props.participantId} field="follow_up" disabled={atLimit || voiceActive}
            onText={(t) => setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t))} />
          <button type="button" onClick={() => send(text, "message")} disabled={busy || atLimit || voiceActive || !text.trim()}>
            {busy ? "Sending…" : "Send"}
          </button>
        </div>
      </div>
      {err && <p className="error">{err}</p>}
    </section>
  );
}
