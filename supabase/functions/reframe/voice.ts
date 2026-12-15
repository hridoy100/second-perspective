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
import { parseSupport, type Turn } from "../_shared/support.ts";
import {
  audioExtension, OPENAI_KEY, REALTIME_MODEL, REALTIME_VOICE, TRANSCRIBE_MODEL, voiceInstructions,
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

  const { data: entry } = await supabase
    .from("entries")
    .select("situation, thought, reframe, participant_id")
    .eq("id", entry_id)
    .maybeSingle();
  if (!entry || entry.participant_id !== participant_id || !entry.reframe) return json({ error: "Entry not found." }, 404);
  const { count } = await supabase.from("voice_sessions").select("id", { count: "exact", head: true }).eq("entry_id", entry_id);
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
        instructions: voiceInstructions({ situation: entry.situation, thought: entry.thought, reframe: entry.reframe, history, support }),
        max_output_tokens: 600,
        audio: {
          input: {
            transcription: { model: TRANSCRIBE_MODEL, language: "en" },
            // Waits for the end of a thought rather than a short silence, so people can pause while they think.
            turn_detection: { type: "semantic_vad", eagerness: "low" },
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
