// Tone of voice (voice_tones). For each spoken input the page sends the voice features it measured; Speak recordings
// also send a short WAV, which an OpenAI audio model labels (calm, tense, sad...). The participant sees the label and
// can confirm or correct it, and later prompts get it as a soft, uncertain hint (toneHint). Voice-based impressions are
// unreliable (accents, microphones, a second language), so the AI is told to use them only to choose how gently to
// respond, never to tell people how they feel.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "./cors.ts";
import { OPENAI_KEY } from "./voice.ts";

export const TONE_MODEL = Deno.env.get("OPENAI_TONE_MODEL") ?? "gpt-audio-mini";
export const TONE_LABELS = ["calm", "hopeful", "neutral", "tense", "worried", "sad", "tired", "frustrated"] as const;
const SOURCES = ["situation", "thought", "rewrite", "follow_up", "voice_chat"];
const MAX_WAV_BASE64 = 3_000_000; // about 70 s of 16 kHz mono

const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : null;

/** Only the known feature fields, as clamped numbers. */
function cleanFeatures(v: unknown) {
  const f = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    seconds: num(f.seconds, 0, 3600),
    speech_ratio: num(f.speech_ratio, 0, 1),
    pauses: num(f.pauses, 0, 1000),
    longest_pause_s: num(f.longest_pause_s, 0, 600),
    loudness_db: num(f.loudness_db, -120, 0),
    loudness_var_db: num(f.loudness_var_db, 0, 60),
    pitch_hz: num(f.pitch_hz, 40, 600),
    pitch_range_st: num(f.pitch_range_st, 0, 24),
    words_per_min: num(f.words_per_min, 0, 400),
  };
}

/** Label one recording's tone, store it with its features, and return the label for the page to show. */
export async function tone(supabase: SupabaseClient, participant_id: string | null, body: Record<string, unknown>) {
  const source = typeof body.source === "string" && SOURCES.includes(body.source) ? body.source : null;
  if (!participant_id || !source) return json({ error: "Missing tone details." }, 400);
  const features = cleanFeatures(body.features);
  const entry_id = typeof body.entry_id === "string" ? body.entry_id : null;
  const voice_id = typeof body.voice_id === "string" ? body.voice_id : null;
  if (voice_id) {
    const { data: s } = await supabase.from("voice_sessions").select("participant_id").eq("id", voice_id).maybeSingle();
    if (!s || s.participant_id !== participant_id) return json({ error: "Voice session not found." }, 404);
  }

  let label: string | null = null, confidence: string | null = null, note: string | null = null;
  const wav = typeof body.audio === "string" && body.audio.length <= MAX_WAV_BASE64 ? body.audio : "";
  if (wav && OPENAI_KEY) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        redirect: "error",
        headers: { Authorization: `Bearer ${OPENAI_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: TONE_MODEL,
          modalities: ["text"],
          messages: [
            {
              role: "system",
              content: `You describe the tone of someone's voice in a short recording, for a research study on reflecting on
setbacks. Judge HOW they sound (pace, energy, pitch, steadiness, pauses), not what the words say, and stay humble:
accents, microphones and speaking a second language all change how a voice sounds. Choose one label from: ${TONE_LABELS.join(", ")}.
Confidence: low, medium or high (use low unless it is clear). Note: under 12 words, describing the voice only (e.g.
"spoke quietly and slowly, with long pauses"), never a diagnosis.
Reply with JSON only: {"label": "...", "confidence": "...", "note": "..."}`,
            },
            {
              role: "user",
              content: [
                { type: "text", text: `Measured in the browser: ${JSON.stringify(features)}` },
                { type: "input_audio", input_audio: { data: wav, format: "wav" } },
              ],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Tone model returned HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const text = String((await res.json())?.choices?.[0]?.message?.content ?? "");
      const out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
      label = TONE_LABELS.find((l) => l === String(out.label ?? "").toLowerCase().trim()) ?? null;
      confidence = ["low", "medium", "high"].find((c) => c === out.confidence) ?? "low";
      note = String(out.note ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null;
    } catch (e) {
      console.warn("tone label failed:", e instanceof Error ? e.message : e);
    }
  }

  const { data, error } = await supabase.from("voice_tones").insert({
    participant_id, entry_id, voice_id, source, features, label, confidence: label ? confidence : null,
    note: label ? note : null, model: label ? TONE_MODEL : null,
  }).select("id").single();
  if (error) {
    console.warn("tone save failed:", error.message);
    return json({ id: null, label, confidence, note });
  }
  return json({ id: data.id, label, confidence, note });
}

/** The participant confirms the label (`right: true`) or corrects it (`label`). */
export async function toneFeedback(supabase: SupabaseClient, participant_id: string | null, body: Record<string, unknown>) {
  const id = typeof body.id === "string" ? body.id : null;
  if (!participant_id || !id) return json({ error: "Missing tone." }, 400);
  const corrected = TONE_LABELS.find((l) => l === body.label) ?? null;
  const change = body.right === true ? { confirmed: true, corrected_label: null } : { confirmed: false, corrected_label: corrected };
  const { error } = await supabase.from("voice_tones").update(change).eq("id", id).eq("participant_id", participant_id);
  if (error) console.warn("tone feedback failed:", error.message);
  return json({ ok: !error });
}

const SOURCE_NAME: Record<string, string> = {
  situation: "describing the situation", thought: "saying their thought", rewrite: "saying their rewrite",
  follow_up: "saying their latest message", voice_chat: "talking",
};

/** A soft prompt hint from the tone labels of these recordings, or "" when there is none. */
export async function toneHint(supabase: SupabaseClient, participant_id: string | null, ids: unknown) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter((x): x is string => typeof x === "string").slice(0, 4);
  if (!participant_id || !list.length) return "";
  const { data } = await supabase.from("voice_tones")
    .select("source, label, confidence, note, confirmed, corrected_label").in("id", list).eq("participant_id", participant_id);
  const lines = (data ?? []).flatMap((t) => {
    const label = t.corrected_label ?? t.label;
    if (!label) return [];
    const said = t.corrected_label ? ` (they corrected the label to ${t.corrected_label})`
      : t.confirmed === true ? " (they confirmed this)" : t.confirmed === false ? " (they said this wasn't right)" : "";
    if (t.confirmed === false && !t.corrected_label) return [];
    return [`- While ${SOURCE_NAME[t.source] ?? "speaking"}, their voice came across as ${label}${t.note ? `: ${t.note}` : ""}${said}.`];
  });
  return lines.length
    ? `\n\nHow they sounded (from their voice; an uncertain impression unless they confirmed it):\n${lines.join("\n")}\n` +
      `Use this only to choose how gently and warmly to respond. Don't describe how they sound or what they feel unless ` +
      `they bring it up, and let their words come first.`
    : "";
}

/** Attach Speak-button tones recorded before the entry existed (the write page) to it. */
export async function linkTones(supabase: SupabaseClient, participant_id: string | null, ids: unknown, entry_id: string) {
  const list = (Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string").slice(0, 4);
  if (!participant_id || !list.length) return;
  const { error } = await supabase.from("voice_tones").update({ entry_id }).in("id", list)
    .eq("participant_id", participant_id).is("entry_id", null);
  if (error) console.warn("tone link failed:", error.message);
}
