// Actions added in Milestone 3, served by the reframe function (same session check and model settings):
//   { action: "clarify", participant_id, situation, thought, emotion?, scenario? }
//     -> { questions: [{ question, options: string[] }] }   (0-2 questions; not stored, the page logs an event)
//   { action: "follow_up", participant_id, entry_id, message, kind, support: {mode, tone}, history: [{role, content}] }
//     -> { reply } | { crisis: true }                       (stored in `followups`)
//   { action: "video_bridge", participant_id, entry_id, support, history, moments: [{segment_id, chapter, label, why,
//     start_seconds, end_seconds}] } -> { bridge: {intro, moments: [{n, relates, learn}], takeaway} }
//                                                            (stored in `followups` as kind "video_bridge")
//   { action: "anonymize", participant_id, texts: string[] } -> { texts: string[] }   (not stored)

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../_shared/cors.ts";
import { isCrisis } from "../_shared/safety.ts";
import type { selectModels } from "../_shared/llm.ts";
import {
  anonymizeMessages,
  clarifyMessages,
  FIELDS,
  followUpMessages,
  fieldQuestion,
  chatContext,
  parseSupport,
  shownStories,
  videoBridgeMessages,
  type FollowUpKind,
  type Turn,
  type VideoBridge,
} from "../_shared/support.ts";
import { toneHint } from "../_shared/tone.ts";

type ChatJSON = NonNullable<ReturnType<typeof selectModels>>["chatJSON"];

const MAX_FOLLOW_UPS = 8; // per entry; the free model tier is shared by everyone in the study
const MAX_BRIDGES = 4; // video explanations per entry (the first, and again after "Show another video")
const KINDS: readonly FollowUpKind[] = ["message", "restyle", "not_fit", "next_step"];
const clean = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export async function clarify(chatJSON: ChatJSON, body: Record<string, unknown>) {
  const situation = clean(body.situation, 2000);
  const thought = clean(body.thought, 1000);
  if (!situation || !thought || isCrisis(situation, thought)) return json({ questions: [] });
  const scenario = typeof body.scenario === "string" ? body.scenario : null;
  const imagined = !!scenario && scenario !== "own";
  // Work stories (internships, jobs) are matched by field, so that question comes first when they haven't named one.
  const fq = fieldQuestion(scenario, `${situation} ${thought}`);
  const fieldQ = fq ? [{ question: fq, options: FIELDS.map((f) => f.label) }] : [];
  try {
    const r = await chatJSON<{ questions?: unknown }>(
      clarifyMessages(situation, thought, clean(body.emotion, 120) || null, imagined),
      { temperature: 0.3, maxTokens: 500 },
    );
    const questions = (Array.isArray(r?.questions) ? r.questions : [])
      .map((q) => {
        const o = (q ?? {}) as Record<string, unknown>;
        const options = (Array.isArray(o.options) ? o.options : [])
          .map((x) => clean(x, 60))
          .filter((x) => x && !/^(other|skip)\b/i.test(x));
        return { question: clean(o.question, 120), options: [...new Set(options)].slice(0, 4) };
      })
      .filter((q) => q.question && q.options.length >= 2 && !isCrisis(q.question, ...q.options))
      .filter((q) => !fieldQ.length || !/\b(field|industry|kind of (internship|work|job)|type of (internship|work|job)|line of work)\b/i.test(q.question))
      // One quick question at most: the work-field one when it applies, otherwise the AI's (if it found one worth asking).
      .slice(0, 1 - fieldQ.length);
    return json({ questions: [...fieldQ, ...questions] });
  } catch (e) {
    console.warn("clarify failed:", e instanceof Error ? e.message : e);
    return json({ questions: fieldQ }); // optional: the page goes straight to the response
  }
}

export async function followUp(
  supabase: SupabaseClient,
  chatJSON: ChatJSON,
  mainModel: string,
  participant_id: string | null,
  body: Record<string, unknown>,
) {
  const t0 = Date.now();
  const entry_id = typeof body.entry_id === "string" ? body.entry_id : null;
  const message = String(body.message ?? "").trim().slice(0, 1000);
  const kind: FollowUpKind = KINDS.includes(body.kind as FollowUpKind) ? (body.kind as FollowUpKind) : "message";
  const support = parseSupport(body.support);
  if (!participant_id || !entry_id) return json({ error: "Missing entry." }, 400);
  if (!message) return json({ error: "Please write a message first." }, 400);

  const [{ data: entry }, { count }] = await Promise.all([
    supabase.from("entries").select("situation, thought, reframe, participant_id, condition, segments_shown, scenario, support").eq("id", entry_id).maybeSingle(),
    supabase.from("followups").select("id", { count: "exact", head: true }).eq("entry_id", entry_id).neq("kind", "video_bridge"),
  ]);
  if (!entry || entry.participant_id !== participant_id || !entry.reframe) return json({ error: "Entry not found." }, 404);
  if ((count ?? 0) >= MAX_FOLLOW_UPS) {
    return json({ error: "You've reached the follow-up limit for this thought. You can continue with the next step below." }, 429);
  }

  const base = { participant_id, entry_id, kind, mode: support.mode, tone: support.tone, message, model: mainModel };
  if (isCrisis(message)) {
    await supabase.from("followups").insert({ ...base, crisis_flagged: true, latency_ms: Date.now() - t0 });
    return json({ crisis: true });
  }

  // The page sends the conversation so far; keep the last few turns and cap their length.
  const history: Turn[] = (Array.isArray(body.history) ? body.history : [])
    .map((t) => {
      const o = (t ?? {}) as Record<string, unknown>;
      return { role: o.role === "assistant" ? "assistant" as const : "user" as const, content: String(o.content ?? "").slice(0, 1200) };
    })
    .filter((t) => t.content.trim())
    .slice(-8);

  try {
    const models = new Set<string>();
    const prompt = followUpMessages({
      situation: entry.situation + chatContext(entry.scenario, entry.situation, entry.thought, entry.support) +
        await toneHint(supabase, participant_id, [...(((entry.support as Record<string, unknown> | null)?.voice_tones as string[]) ?? []), body.voice_tone]).catch(() => ""),
      thought: entry.thought, reframe: entry.reframe, history, message, kind, support,
      stories: await shownStories(supabase, entry.condition, entry.segments_shown).catch(() => []),
    });
    const opts = { temperature: 0.5, maxTokens: 700, onModel: (m: string) => models.add(m) };
    let reply = String((await chatJSON<{ reply?: string }>(prompt, opts))?.reply ?? "").trim().slice(0, 2000);
    // Too many questions annoy people who are upset: at most one question in the whole conversation. A reply that asks
    // more (a second question, or any after one was already asked) is rewritten once as statements.
    const askedBefore = history.some((t) => t.role === "assistant" && t.content.includes("?"));
    const questions = (reply.match(/\?/g) ?? []).length;
    if (reply && (questions > 1 || (askedBefore && questions > 0))) {
      const again = await chatJSON<{ reply?: string }>([
        ...prompt,
        { role: "assistant", content: JSON.stringify({ reply }) },
        { role: "user", content: "(Note from the study tool, not from them: rewrite that reply without any questions. Keep what it says, but say it as calm, warm statements. Same JSON format.)" },
      ], opts).catch(() => null);
      const fixed = String(again?.reply ?? "").trim().slice(0, 2000);
      if (fixed && (fixed.match(/\?/g) ?? []).length < questions) reply = fixed;
    }
    if (!reply) throw new Error("Empty follow-up reply from model");
    if (isCrisis(reply)) throw new Error("Follow-up reply failed the safety screen");
    await supabase.from("followups").insert({
      ...base, reply, model: [...models].join(", ") || mainModel, latency_ms: Date.now() - t0,
    });
    return json({ reply });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(msg);
    await supabase.from("followups").insert({ ...base, error: msg.slice(0, 1000), latency_ms: Date.now() - t0 });
    return json({ error: "Sorry, something went wrong. Please try again." }, 502);
  }
}

/** The conversation the page sends: the last few turns, each capped. */
function parseHistory(v: unknown): Turn[] {
  return (Array.isArray(v) ? v : [])
    .map((t) => {
      const o = (t ?? {}) as Record<string, unknown>;
      return { role: o.role === "assistant" ? "assistant" as const : "user" as const, content: String(o.content ?? "").slice(0, 1200) };
    })
    .filter((t) => t.content.trim())
    .slice(-8);
}

/** Why the storyline below was suggested, how each moment relates to them, and what they could take from it. */
export async function videoBridge(
  supabase: SupabaseClient,
  chatJSON: ChatJSON,
  mainModel: string,
  participant_id: string | null,
  body: Record<string, unknown>,
) {
  const t0 = Date.now();
  const entry_id = typeof body.entry_id === "string" ? body.entry_id : null;
  if (!participant_id || !entry_id) return json({ error: "Missing entry." }, 400);
  // The moments on the page now (after any "Show another video"), in page order.
  type M = { id: string; chapter: string; label: string; why: string; start_seconds: number; end_seconds: number };
  const moments: M[] = (Array.isArray(body.moments) ? body.moments : []).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.segment_id !== "string" || !["felt", "turn", "helped"].includes(String(o.chapter))) return [];
    const start = Number(o.start_seconds), end = Number(o.end_seconds);
    return [{
      id: o.segment_id, chapter: String(o.chapter), label: clean(o.label, 120), why: clean(o.why, 400),
      start_seconds: Number.isFinite(start) ? start : 0, end_seconds: Number.isFinite(end) ? end : 0,
    }];
  }).slice(0, 3);
  if (!moments.length) return json({ error: "No videos to explain." }, 400);
  const support = parseSupport(body.support);

  const [{ data: entry }, { count }] = await Promise.all([
    supabase.from("entries").select("situation, thought, reframe, participant_id, condition, scenario, support").eq("id", entry_id).maybeSingle(),
    supabase.from("followups").select("id", { count: "exact", head: true }).eq("entry_id", entry_id).eq("kind", "video_bridge"),
  ]);
  if (!entry || entry.participant_id !== participant_id || !entry.reframe || entry.condition !== "video") {
    return json({ error: "Entry not found." }, 404);
  }
  if ((count ?? 0) >= MAX_BRIDGES) return json({ error: "The videos have already been explained for this thought." }, 429);

  const history = parseHistory(body.history);
  const message = moments.map((m, i) => `${i + 1}. ${m.chapter}: ${m.id}`).join("; ").slice(0, 1000);
  const base = { participant_id, entry_id, kind: "video_bridge", mode: support.mode, tone: support.tone, message, model: mainModel };
  if (history.some((t) => t.role === "user" && isCrisis(t.content))) {
    await supabase.from("followups").insert({ ...base, crisis_flagged: true, latency_ms: Date.now() - t0 });
    return json({ crisis: true });
  }

  try {
    const stories = await shownStories(supabase, "video", moments);
    if (stories.length !== moments.length) throw new Error("Some moments could not be found");
    const models = new Set<string>();
    const r = await chatJSON<Record<string, unknown>>(
      videoBridgeMessages({
        situation: entry.situation + chatContext(entry.scenario, entry.situation, entry.thought, entry.support),
        thought: entry.thought, reframe: entry.reframe, history, support, stories,
      }),
      { temperature: 0.4, maxTokens: 1200, onModel: (m) => models.add(m) },
    );
    const items = Array.isArray(r?.moments) ? r.moments as Record<string, unknown>[] : [];
    const bridge: VideoBridge = {
      intro: clean(r?.intro, 600),
      moments: moments.map((_, i) => {
        const o = items.find((x) => Number(x?.n) === i + 1) ?? items[i] ?? {};
        return { n: i + 1, relates: clean(o.relates, 500), learn: clean(o.learn, 300) };
      }),
      takeaway: clean(r?.takeaway, 300),
    };
    if (!bridge.intro || bridge.moments.some((m) => !m.relates || !m.learn)) throw new Error("Incomplete video explanation");
    const all = [bridge.intro, bridge.takeaway, ...bridge.moments.flatMap((m) => [m.relates, m.learn])];
    if (isCrisis(...all)) throw new Error("Video explanation failed the safety screen");
    await supabase.from("followups").insert({
      ...base, reply: JSON.stringify(bridge), model: [...models].join(", ") || mainModel, latency_ms: Date.now() - t0,
    });
    return json({ bridge });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(msg);
    await supabase.from("followups").insert({ ...base, error: msg.slice(0, 1000), latency_ms: Date.now() - t0 });
    return json({ error: "Sorry, the videos couldn't be explained just now. Please try again." }, 502);
  }
}

export async function anonymize(chatJSON: ChatJSON, body: Record<string, unknown>) {
  const texts = (Array.isArray(body.texts) ? body.texts : []).map((t) => String(t ?? "").slice(0, 1000)).slice(0, 6);
  if (!texts.length) return json({ texts: [] });
  try {
    const r = await chatJSON<{ texts?: unknown }>(anonymizeMessages(texts), { temperature: 0, maxTokens: 1500 });
    const out = Array.isArray(r?.texts) ? r.texts.map((t) => String(t ?? "").trim().slice(0, 1000)) : [];
    if (out.length !== texts.length || out.some((t) => !t)) throw new Error("Anonymized texts did not line up");
    return json({ texts: out });
  } catch (e) {
    console.warn("anonymize failed:", e instanceof Error ? e.message : e);
    return json({ error: "Could not prepare an anonymized version. You can still edit the text yourself." }, 502);
  }
}
