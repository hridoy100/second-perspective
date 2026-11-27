// POST /functions/v1/index-segments   (researchers only)
// header: x-admin-token: <ADMIN_TOKEN secret>
// body:   { "all": true }  to re-embed every segment; default embeds only rows missing an embedding.
// Uses the same gte-small model as `reframe`, so query and segment vectors match.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { embed } from "../_shared/embed.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const adminToken = Deno.env.get("ADMIN_TOKEN");
  if (!adminToken || req.headers.get("x-admin-token") !== adminToken) return json({ error: "Forbidden" }, 403);

  const body = await req.json().catch(() => ({}));
  let q = supabase
    .from("segments")
    .select("id, challenge, how_they_coped, summary, themes, thinking_traps, speaker_context, transcript_excerpt");
  if (!body.all) q = q.is("embedding", null);
  const { data: rows, error } = await q;
  if (error) return json({ error: error.message }, 500);

  let done = 0;
  for (const r of rows ?? []) {
    const text = [
      `Challenge: ${r.challenge}`,
      r.how_they_coped ? `How they coped: ${r.how_they_coped}` : "",
      `Summary: ${r.summary}`,
      `Themes: ${(r.themes ?? []).join(", ")}`,
      `Thinking traps: ${(r.thinking_traps ?? []).join(", ")}`,
      r.speaker_context ? `Speaker: ${r.speaker_context}` : "",
      r.transcript_excerpt ? `Excerpt: ${String(r.transcript_excerpt).slice(0, 1200)}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const vec = await embed(text);
    const { error: upErr } = await supabase
      .from("segments")
      .update({ embedding: JSON.stringify(vec), updated_at: new Date().toISOString() })
      .eq("id", r.id);
    if (upErr) return json({ error: upErr.message, done }, 500);
    done++;
  }
  return json({ indexed: done });
});
