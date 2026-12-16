// Voice actions, served by the reframe function (same session check):
//   { action: "transcribe", participant_id, audio: <base64>, mime }  -> { text }   (speak-to-type; audio not stored)
//   { action: "voice_session", participant_id, entry_id, support, history }
//     -> { voice_id, token, expires_at, model }   (a short-lived OpenAI Realtime key; the browser connects to OpenAI
//        directly over WebRTC, so audio never passes through our server)
//   { action: "voice_turn", participant_id, voice_id, role, text?, seconds?, end? } -> { crisis }
//     (appends a finished transcript turn to `voice_sessions`; a user turn is safety-screened)

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../_shared/cors.ts";
import { isCrisis } from "../_shared/safety.ts";
import { chatContext, parseSupport, shownStories, type Turn } from "../_shared/support.ts";
import {
  audioExtension, OPENAI_KEY, REALTIME_MODEL, REALTIME_VOICE, TRANSCRIBE_MODEL, TTS_MODEL, voiceInstructions,
} from "../_shared/voice.ts";

const MAX_AUDIO_BASE64 = 3_000_000; // about 2 MB of audio: over two minutes of speech
const MAX_SESSIONS_PER_ENTRY = 3;
const MAX_TURNS = 80;
const unavailable = () => json({ error: "Voice isn't available right now. You can keep typing." }, 503);

export async function transcribe(body: Record<string, unknown>) {
  if (!OPENAI_KEY) return unavailable();
  const audio = typeof body.audio === "string" ? body.audio : "";
  const mime = typeof body.mime === "string" ? body.mime.slice(0, 60) : "audio/webm";
  if (!audio || audio.length > MAX_AUDIO_BASE64) return json({ error: "That recording is too long. Try a shorter one." }, 400);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
  } catch {
    return json({ error: "Could not read the recording." }, 400);
  }
  const form = new FormData();
  form.append("model", TRANSCRIBE_MODEL);
  form.append("language", "en");
  form.append("response_format", "json");
  form.append("file", new Blob([bytes], { type: mime.split(";")[0] }), `speech.${audioExtension(mime)}`);
  try {
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", redirect: "error", headers: { Authorization: `Bearer ${OPENAI_KEY}` }, body: form,
    });
    if (!res.ok) throw new Error(`Transcription returned HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return json({ text: String(data?.text ?? "").trim().slice(0, 2000) });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return json({ error: "Could not turn that recording into text. Please try again or type instead." }, 502);
  }
}

export async function voiceSession(supabase: SupabaseClient, participant_id: string | null, body: Record<string, unknown>) {
  if (!OPENAI_KEY) return unavailable();
  const entry_id = typeof body.entry_id === "string" ? body.entry_id : null;
  if (!participant_id || !entry_id) return json({ error: "Missing entry." }, 400);
  const support = parseSupport(body.support);

  // Both lookups at once: every step here delays the start of the conversation.
  const [{ data: entry }, { count }] = await Promise.all([
    supabase.from("entries").select("situation, thought, reframe, participant_id, condition, segments_shown, scenario, support").eq("id", entry_id).maybeSingle(),
    supabase.from("voice_sessions").select("id", { count: "exact", head: true }).eq("entry_id", entry_id),
  ]);
  if (!entry || entry.participant_id !== participant_id || !entry.reframe) return json({ error: "Entry not found." }, 404);
  if ((count ?? 0) >= MAX_SESSIONS_PER_ENTRY) {
    return json({ error: "You've reached the voice limit for this thought. You can keep typing below." }, 429);
  }

  const history: Turn[] = (Array.isArray(body.history) ? body.history : [])
    .map((t) => {
      const o = (t ?? {}) as Record<string, unknown>;
      return { role: o.role === "assistant" ? "assistant" as const : "user" as const, content: String(o.content ?? "").slice(0, 1200) };
    })
    .filter((t) => t.content.trim())
    .slice(-8);

  const stories = await shownStories(supabase, entry.condition, entry.segments_shown).catch(() => []);
  const res = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    redirect: "error",
    headers: { Authorization: `Bearer ${OPENAI_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // Only for opening the connection; the conversation itself is capped in the page.
      expires_after: { anchor: "created_at", seconds: 120 },
      session: {
        type: "realtime",
        model: REALTIME_MODEL,
        instructions: voiceInstructions({ situation: entry.situation + chatContext(entry.scenario, entry.situation, entry.thought, entry.support), thought: entry.thought, reframe: entry.reframe, history, support, stories }),
        // No cap: a reply's audio uses many tokens per second, and a 600-token cap cut stories off mid-sentence. The
        // prompt keeps replies short; the 2-minute limit bounds the rest.
        max_output_tokens: "inf",
        audio: {
          input: {
            transcription: { model: TRANSCRIBE_MODEL, language: "en" },
            // Waits for the end of a thought rather than a short silence, so people can pause while they think. "low", the
            // most patient: "medium" cut people off mid-thought, and the study needs them to say as much as they want.
            // The AI isn't stopped by any sound at all (a cough, an "mm-hm", its own voice echoing from the speakers):
            // the page stops it only when the participant keeps talking over it (VoiceChat.tsx, INTERRUPT_AFTER_MS).
            turn_detection: { type: "semantic_vad", eagerness: "low", interrupt_response: false },
            noise_reduction: { type: "near_field" },
          },
          output: { voice: REALTIME_VOICE },
        },
      },
    }),
  }).catch((e) => {
    console.error(e);
    return null;
  });
  if (!res?.ok) {
    console.error("realtime client secret failed:", res?.status, res && (await res.text()).slice(0, 300));
    return unavailable();
  }
  const secret = await res.json();
  const { data: row, error } = await supabase
    .from("voice_sessions")
    .insert({ participant_id, entry_id, model: REALTIME_MODEL, mode: support.mode, tone: support.tone })
    .select("id")
    .single();
  if (error || !row) return json({ error: "Could not start voice. Please try again." }, 503);
  return json({ voice_id: row.id, token: secret.value, expires_at: secret.expires_at, model: REALTIME_MODEL });
}

export async function voiceTurn(supabase: SupabaseClient, participant_id: string | null, body: Record<string, unknown>) {
  const voice_id = typeof body.voice_id === "string" ? body.voice_id : null;
  if (!participant_id || !voice_id) return json({ error: "Missing voice session." }, 400);
  const { data: s } = await supabase
    .from("voice_sessions")
    .select("participant_id, transcript, crisis_flagged")
    .eq("id", voice_id)
    .maybeSingle();
  if (!s || s.participant_id !== participant_id) return json({ error: "Voice session not found." }, 404);

  const role = body.role === "assistant" ? "assistant" : "user";
  const text = String(body.text ?? "").trim().slice(0, 2000);
  const transcript = Array.isArray(s.transcript) ? s.transcript : [];
  const crisis = role === "user" && !!text && isCrisis(text);
  const change: Record<string, unknown> = {};
  if (text && transcript.length < MAX_TURNS) change.transcript = [...transcript, { role, text, at: new Date().toISOString() }];
  if (crisis) change.crisis_flagged = true;
  if (Number.isFinite(body.seconds)) change.seconds = Math.max(0, Math.min(3600, Math.round(Number(body.seconds))));
  if (body.end === true) change.ended_at = new Date().toISOString();
  if (Object.keys(change).length) {
    const { error } = await supabase.from("voice_sessions").update(change).eq("id", voice_id);
    if (error) console.warn("voice transcript save failed:", error.message);
  }
  return json({ crisis: crisis || !!s.crisis_flagged });
}

/** Reads one of the AI's typed replies aloud (OpenAI text-to-speech), in the voice chat's voice. Only a reply already
 *  saved for this participant's entry can be read, so this can't be used to voice arbitrary text. */
export async function speak(supabase: SupabaseClient, participant_id: string | null, body: Record<string, unknown>) {
  if (!OPENAI_KEY) return unavailable();
  const entry_id = typeof body.entry_id === "string" ? body.entry_id : null;
  const text = String(body.text ?? "").trim();
  if (!participant_id || !entry_id || !text || text.length > 2000) return json({ error: "Nothing to read." }, 400);
  // Only replies the AI gave on this participant's own entry (compared without spacing differences).
  const norm = (t: unknown) => String(t ?? "").replace(/\s+/g, " ").trim();
  const { data } = await supabase.from("followups").select("reply")
    .eq("entry_id", entry_id).eq("participant_id", participant_id);
  if (!(data ?? []).some((r) => norm(r.reply) === norm(text))) return json({ error: "Nothing to read." }, 404);

  const say = (voice: string) =>
    fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${OPENAI_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: TTS_MODEL, voice, input: text, response_format: "mp3",
        instructions: "Speak like a warm, caring friend talking one-to-one: natural, relaxed and conversational, with " +
          "gentle pauses and real warmth; vary your pace and pitch like a person, not a narrator or an announcer.",
      }),
    });
  try {
    let res = await say(REALTIME_VOICE);
    if (res.status === 400) res = await say("coral"); // a voice this speech model doesn't offer
    if (!res.ok) throw new Error(`Speech returned HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return json({ audio: btoa(bin), mime: "audio/mpeg" });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return json({ error: "Couldn't read that aloud right now." }, 502);
  }
}
