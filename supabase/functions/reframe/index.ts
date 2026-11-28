// POST /functions/v1/reframe
// body: { participant_id, condition: "text" | "video", round?: 1 | 2, situation, thought,
//         emotion?, belief_before?: 1-10, emotion_before?: 1-10 }
// Generates a reframe, and in the video condition also retrieves + explains 1-2 segments.
// Every request is stored in `entries` (service role) and the new entry id is returned.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { chatJSON, MODEL } from "../_shared/llm.ts";
import { embed } from "../_shared/embed.ts";
import { isCrisis } from "../_shared/safety.ts";
import {
  analyzeAndReframeMessages,
  explainMessages,
  THINKING_TRAPS,
  type Candidate,
  type ExpertReference,
} from "../_shared/prompts.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

type Analysis = { summary: string; themes: string[]; thinking_traps: string[]; reframe: string };
type Picks = { picks: { id: string; why: string }[] };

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

  const participant_id = typeof body.participant_id === "string" ? body.participant_id : null;
  const condition = body.condition === "text" ? "text" : "video";
  const round = body.round === 1 || body.round === 2 ? body.round : null;
  const situation = String(body.situation ?? "").trim().slice(0, 2000);
  const thought = String(body.thought ?? "").trim().slice(0, 1000);
  if (!situation || !thought) return json({ error: "Please describe both the situation and the thought." }, 400);
  const emotion = String(body.emotion ?? "").trim().slice(0, 60) || null;
  const scale = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10 ? (v as number) : null);
  const belief_before = scale(body.belief_before);
  const emotion_before = scale(body.emotion_before);

  const base = {
    participant_id, condition, round, situation, thought, emotion, belief_before, emotion_before, model: MODEL,
  };

  // 1. Safety screen
  if (isCrisis(situation, thought)) {
    const { data } = await supabase
      .from("entries")
      .insert({ ...base, crisis_flagged: true, latency_ms: Date.now() - t0 })
      .select("id")
      .single();
    return json({ entry_id: data?.id ?? null, crisis: true });
  }

  try {
    // 2. One embedding of the participant's input, reused for both retrievals below.
    const queryEmbedding = JSON.stringify(await embed(`${situation}\n${thought}`));

    // 3. Most similar expert reframes (Sharma et al. dataset) as references. Optional: skip on error.
    let references: (ExpertReference & { id: number })[] = [];
    const { data: refs, error: refErr } = await supabase.rpc("match_reframing_examples", {
      query_embedding: queryEmbedding,
      match_count: 3,
    });
    if (refErr) console.warn("reference retrieval failed:", refErr.message);
    else references = (refs ?? []) as typeof references;

    // 4. Analyze + reframe in one call (keeps us well inside free-tier rate limits)
    const a = await chatJSON<Analysis>(analyzeAndReframeMessages(situation, thought, emotion, references));
    const analysis = {
      summary: String(a.summary ?? ""),
      themes: Array.isArray(a.themes) ? a.themes.map(String).slice(0, 3) : [],
      thinking_traps: Array.isArray(a.thinking_traps)
        ? a.thinking_traps.map(String).filter((t) => THINKING_TRAPS.includes(t.toLowerCase())).slice(0, 3)
        : [],
    };
    const reframe = String(a.reframe ?? "").trim();
    if (!reframe) throw new Error("Empty reframe from model");

    // 5. Video condition: retrieve + explain
    let segments: unknown[] = [];
    let segments_shown: unknown[] = [];
    if (condition === "video") {
      const { data: candidates, error } = await supabase.rpc("match_segments", {
        query_embedding: queryEmbedding,
        match_count: 5,
      });
      if (error) throw error;

      if (candidates && candidates.length > 0) {
        const p = await chatJSON<Picks>(
          explainMessages(situation, thought, analysis.summary, candidates as Candidate[]),
          { temperature: 0.3, maxTokens: 1000 },
        );
        const byId = new Map((candidates as Record<string, unknown>[]).map((c) => [c.id as string, c]));
        const picks = (Array.isArray(p.picks) ? p.picks : [])
          .filter((x) => x && byId.has(x.id))
          .slice(0, 2);
        segments = picks.map((x) => ({ ...byId.get(x.id), why: String(x.why ?? "") }));
        segments_shown = picks.map((x) => ({
          id: x.id,
          similarity: byId.get(x.id)?.similarity,
          why: x.why,
        }));
      }
    }

    const { data: entry } = await supabase
      .from("entries")
      .insert({
        ...base,
        analysis,
        reframe,
        examples_used: references.map((r) => r.id),
        segments_shown,
        latency_ms: Date.now() - t0,
      })
      .select("id")
      .single();

    return json({ entry_id: entry?.id ?? null, crisis: false, condition, analysis, reframe, segments });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(message);
    await supabase.from("entries").insert({ ...base, error: message.slice(0, 1000), latency_ms: Date.now() - t0 });
    return json({ error: "Sorry, something went wrong generating a response. Please try again." }, 502);
  }
});
