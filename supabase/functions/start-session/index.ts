import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { accessConfigured, hasSession, issueSession, matchesAccessCode } from "../_shared/access.ts";
import { modelCatalog } from "../_shared/llm.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!accessConfigured) return json({ error: "Study sign-in is awaiting setup. Ask the researcher to configure the access code in Supabase." }, 503);
  const body = await req.json().catch(() => null);
  if (body?.action === "models") {
    if (!await hasSession(req, body.participant_id)) return json({ error: "Enter the study access code to continue." }, 401);
    return json(modelCatalog);
  }
  if (!await matchesAccessCode(body?.code)) return json({ error: "That access code is incorrect." }, 403);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 100 || !["text-first", "video-first"].includes(body.order)) {
    return json({ error: "Enter a name or study alias and a study order." }, 400);
  }
  const id = crypto.randomUUID();
  const session = await issueSession(id);
  const { error } = await db.from("participants").insert({ id, name, condition_order: body.order });
  if (error) return json({ error: "Could not start the session. Please try again." }, 503);
  return json({ id, ...session, catalog: modelCatalog });
});
