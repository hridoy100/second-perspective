// POST /functions/v1/rewrite
// body: { participant_id, entry_id, rewrite, traps_selected?: string[],
//         suggestions_shown?: number, suggestions_accepted?: [{kind, text}] }
// body: { action: "suggest", participant_id, entry_id, text }  -> { suggestion } (type-ahead ghost text, not stored)
// The participant's own attempt at a balanced version of their thought ("Your turn" step).
// Situation, thought and the AI reframe are read from the entry, not trusted from the browser.
// Every attempt is stored in `rewrites` with the AI feedback.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { selectModels } from "../_shared/llm.ts";
import { hasSession } from "../_shared/access.ts";
import { isCrisis } from "../_shared/safety.ts";
import { rewriteFeedbackMessages, rewriteSuggestMessages, THINKING_TRAPS } from "../_shared/prompts.ts";
import { toneHint } from "../_shared/tone.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const MAX_ATTEMPTS = 5;
// Claims about the person's own strengths ("my skills", "I'm capable"), not phrases like "learn from this experience".
const INVENTED =
  /\b(my|i have|i've|i('|’)ve (got|built|gained))\s+(\w+\s+){0,2}(skills?|experience|talents?|strengths?|abilities)\b|\bi('|’)?m\s+(capable|qualified|talented|good at)\b|\b(succeeded|achievements?)\b/g;
const ASSESSMENTS = ["balanced", "partly", "not_yet"];

type Feedback = { feedback: string; assessment: string; still_traps: string[] };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const t0 = Date.now();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const participant_id = typeof body?.participant_id === "string" ? body.participant_id : null;
  if (!await hasSession(req, participant_id)) return json({ error: "Enter the study access code to continue." }, 401);
  const models = selectModels(body.settings);
  if (!models) return json({ error: "Select an available provider and model in Settings." }, 400);
  const { mainModel, chatJSON } = models;

  const entry_id = typeof body.entry_id === "string" ? body.entry_id : null;

  if (body.action === "suggest") return suggest(chatJSON, participant_id, entry_id, String(body.text ?? "").slice(0, 1000));

  const rewrite = String(body.rewrite ?? "").trim().slice(0, 1000);
  const traps_selected = (Array.isArray(body.traps_selected) ? body.traps_selected : [])
    .map((t) => String(t).toLowerCase())
    .filter((t) => THINKING_TRAPS.includes(t))
    .slice(0, 5);
  if (!participant_id || !entry_id) return json({ error: "Missing entry." }, 400);
  if (!rewrite) return json({ error: "Please write your version of the thought first." }, 400);

  const { data: entry } = await supabase
    .from("entries")
    .select("situation, thought, reframe, participant_id")
    .eq("id", entry_id)
    .maybeSingle();
  if (!entry || entry.participant_id !== participant_id) return json({ error: "Entry not found." }, 404);

  const { data: previous } = await supabase
    .from("rewrites")
    .select("rewrite, feedback")
    .eq("entry_id", entry_id)
    .order("created_at");
  const attempt = (previous?.length ?? 0) + 1;
  if (attempt > MAX_ATTEMPTS) return json({ error: "That's the last attempt for this thought." }, 429);

  // Type-ahead suggestions the participant saw and accepted (Tab) while writing this attempt.
  const suggestions_shown = Number.isInteger(body.suggestions_shown) ? Math.min(body.suggestions_shown as number, 1000) : 0;
  const suggestions_accepted = (Array.isArray(body.suggestions_accepted) ? body.suggestions_accepted : [])
    .slice(0, 50)
    .map((x) => ({ kind: String((x as Record<string, unknown>)?.kind ?? "").slice(0, 10), text: String((x as Record<string, unknown>)?.text ?? "").slice(0, 300) }));
  const base = { entry_id, participant_id, attempt, rewrite, traps_selected, suggestions_shown, suggestions_accepted, model: mainModel };

  if (isCrisis(rewrite)) {
    await supabase.from("rewrites").insert({ ...base, crisis_flagged: true, latency_ms: Date.now() - t0 });
    return json({ crisis: true });
  }

  try {
    let modelUsed = mainModel;
    const f = await chatJSON<Feedback>(
      rewriteFeedbackMessages({
        // If they spoke the rewrite, how their voice came across (a soft hint).
        situation: entry.situation + await toneHint(supabase, participant_id, body.voice_tone).catch(() => ""),
        thought: entry.thought,
        reframe: entry.reframe,
        trapsSelected: traps_selected,
        rewrite,
        previous: (previous ?? []).filter((p) => p.feedback) as { rewrite: string; feedback: string }[],
      }),
      { temperature: 0.4, maxTokens: 1000, onModel: (m) => (modelUsed = m) },
    );
    const feedback = String(f.feedback ?? "").trim();
    if (!feedback) throw new Error("Empty feedback from model");
    const assessment = ASSESSMENTS.includes(f.assessment) ? f.assessment : null;
    const still_traps = (Array.isArray(f.still_traps) ? f.still_traps : [])
      .map((t) => String(t).toLowerCase())
      .filter((t) => THINKING_TRAPS.includes(t))
      .slice(0, 2);

    await supabase
      .from("rewrites")
      .insert({ ...base, model: modelUsed, feedback, assessment, still_traps, latency_ms: Date.now() - t0 });
    return json({ crisis: false, feedback, assessment, still_traps });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(message);
    await supabase.from("rewrites").insert({ ...base, error: message.slice(0, 1000), latency_ms: Date.now() - t0 });
    return json({ error: "Sorry, something went wrong getting feedback. Please try again." }, 502);
  }
});

// Ghost-text suggestion for the rewrite box. Cheap and fast (small model), not stored; acceptance is recorded
// with the next rewrite attempt instead.
async function suggest(chatJSON: NonNullable<ReturnType<typeof selectModels>>["chatJSON"], participant_id: string | null, entry_id: string | null, text: string) {
  if (!participant_id || !entry_id) return json({ suggestion: "" });
  const { data: entry } = await supabase
    .from("entries")
    .select("situation, thought, reframe, participant_id")
    .eq("id", entry_id)
    .maybeSingle();
  if (!entry || entry.participant_id !== participant_id) return json({ suggestion: "" });
  try {
    const said = `${entry.situation} ${entry.thought} ${text}`.toLowerCase();
    let suggestion = "";
    const dropped: string[] = []; // why earlier tries were discarded (returned for debugging; the page ignores it)
    // One retry: the guard below sometimes drops a suggestion, and an empty box is worse than a second call.
    for (let i = 0; i < 2 && !suggestion; i++) {
      const r = await chatJSON<{ suggestion?: string }>(
        rewriteSuggestMessages({ situation: entry.situation, thought: entry.thought, reframe: entry.reframe, text }),
        // One full suggestion per rewrite: use the main model, which follows the no-invented-facts rule more
        // reliably. Continuations happen while typing, so they use the small fast model with its own rate limit.
        { continuation: Boolean(text.trim()), temperature: 0.4, maxTokens: text.trim() ? 400 : 800 },
      );
      suggestion = trimStrengthClaims(
        dropOverlap(text, String(r.suggestion ?? "").replace(/\s+/g, " ").trimEnd().slice(0, 240)),
      );
      // Last guard against invented strengths: drop the suggestion if it claims something they never wrote.
      const claims = suggestion.toLowerCase().match(INVENTED) ?? [];
      if (claims.some((c) => !said.includes(c)) || isCrisis(suggestion)) {
        dropped.push(`guard: ${suggestion}`);
        suggestion = "";
      } else if (!suggestion) dropped.push(`empty: ${JSON.stringify(r).slice(0, 200)}`);
      if (text.trim()) break; // continuations: no retry, the next pause in typing asks again
    }
    return json({ suggestion, dropped });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(message);
    return json({ suggestion: "", dropped: [`error: ${message.slice(0, 200)}`] }); // suggestions are optional
  }
}

// The model sometimes starts its continuation by repeating the last words already typed ("...hurts, but" ->
// "but I..."). Remove the longest such overlap (up to 8 words).
function dropOverlap(text: string, suggestion: string) {
  const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  const typed = text.trim().split(/\s+/).filter(Boolean).map(norm);
  const words = suggestion.trim().split(/\s+/).filter(Boolean);
  for (let k = Math.min(8, typed.length, words.length); k > 0; k--) {
    if (typed.slice(-k).join(" ") === words.slice(0, k).map(norm).join(" ")) return words.slice(k).join(" ");
  }
  return suggestion;
}

// The model likes to end with "...a new role that fits my experience" even when told not to. Trim that kind of
// phrase ("that fits my experience", "using my skills") instead of throwing the whole suggestion away.
function trimStrengthClaims(suggestion: string) {
  return suggestion
    .replace(
      /,?\s*(that|which|where)?\s*(fits|fit|matches|match|suits|suit|uses|use|using|draws on|builds on)\s+my\s+(\w+\s+){0,2}(skills?|experience|abilities|strengths|talents)\b/gi,
      "",
    )
    .replace(/\s+([.,;!?])/g, "$1")
    .trim();
}
