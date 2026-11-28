// POST /functions/v1/index-segments   (researchers only; called by scripts/seed.mjs and scripts/shortlist.py)
// header: x-admin-token: <ADMIN_TOKEN secret>
// body:   { "target": "segments" | "windows" | "examples" | "chunks", "limit"?: number }
//         Embeds up to `limit` rows that have no embedding yet and returns how many are left.
// body:   { "action": "search", "query": "...", "match_count"?: number }
//         Semantic search over the transcript corpus (transcript_chunks); returns the closest chunks.
// Small batches keep each call well inside Edge Function time limits; the seed script loops.
// Uses the same gte-small model as `reframe`, so query and stored vectors match.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { embed } from "../_shared/embed.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

type Row = Record<string, unknown> & { id: string | number };

const TARGETS = {
  segments: {
    table: "segments",
    columns: "id, challenge, how_they_coped, summary, themes, thinking_traps, speaker_context, transcript_excerpt",
    text: (r: Row) =>
      [
        `Challenge: ${r.challenge}`,
        r.how_they_coped ? `How they coped: ${r.how_they_coped}` : "",
        `Summary: ${r.summary}`,
        `Themes: ${((r.themes as string[]) ?? []).join(", ")}`,
        `Thinking traps: ${((r.thinking_traps as string[]) ?? []).join(", ")}`,
        r.speaker_context ? `Speaker: ${r.speaker_context}` : "",
        r.transcript_excerpt ? `Excerpt: ${String(r.transcript_excerpt).slice(0, 1200)}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
  },
  windows: {
    table: "segment_windows",
    columns: "id, text",
    text: (r: Row) => String(r.text),
  },
  chunks: {
    table: "transcript_chunks",
    columns: "id, text",
    text: (r: Row) => String(r.text),
  },
  examples: {
    table: "reframing_examples",
    columns: "id, situation, thought",
    // Same shape as the query text in `reframe` (situation + thought).
    text: (r: Row) => `${r.situation}\n${r.thought}`,
  },
} as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const adminToken = Deno.env.get("ADMIN_TOKEN");
  if (!adminToken || req.headers.get("x-admin-token") !== adminToken) return json({ error: "Forbidden" }, 403);

  const body = await req.json().catch(() => ({}));

  if (body.action === "search") {
    const query = String(body.query ?? "").trim().slice(0, 2000);
    if (!query) return json({ error: "Missing query" }, 400);
    const { data, error } = await supabase.rpc("match_transcript_chunks", {
      query_embedding: JSON.stringify(await embed(query)),
      match_count: Math.min(Math.max(Number(body.match_count) || 20, 1), 100),
    });
    if (error) return json({ error: error.message }, 500);
    return json({ matches: data ?? [] });
  }

  const target = TARGETS[
    body.target === "examples" ? "examples" : body.target === "chunks" ? "chunks" : body.target === "windows" ? "windows" : "segments"
  ];
  const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 50);

  const { data: rows, error } = await supabase
    .from(target.table)
    .select(target.columns)
    .is("embedding", null)
    .limit(limit);
  if (error) return json({ error: error.message }, 500);

  let indexed = 0;
  for (const r of (rows ?? []) as unknown as Row[]) {
    const vec = await embed(target.text(r));
    const { error: upErr } = await supabase
      .from(target.table)
      .update({ embedding: JSON.stringify(vec) })
      .eq("id", r.id);
    if (upErr) return json({ error: upErr.message, indexed }, 500);
    indexed++;
  }

  const { count } = await supabase
    .from(target.table)
    .select("id", { count: "exact", head: true })
    .is("embedding", null);

  return json({ target: target.table, indexed, remaining: count ?? 0 });
});
