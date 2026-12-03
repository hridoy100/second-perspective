import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { accessConfigured, hasSession, issueSession, matchesAccessCode } from "../_shared/access.ts";
import { modelCatalog } from "../_shared/llm.ts";
import { OFFERED_STYLES, WRITING_HELP } from "../_shared/prompts.ts";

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
  // Researcher changes a running session's groups (Settings). Applies to the next thought; each entry records the
  // group it actually used (entries.writing.help, entries.retrieval.enhance), so earlier entries keep theirs.
  if (body?.action === "set_groups") {
    if (!await hasSession(req, body.participant_id)) return json({ error: "Enter the study access code to continue." }, 401);
    const change: Record<string, unknown> = {};
    if (typeof body.enhance === "boolean") change.enhance = body.enhance;
    if ((WRITING_HELP as readonly string[]).includes(body.writing_help)) change.writing_help = body.writing_help;
    if (!Object.keys(change).length) return json({ error: "Nothing to change." }, 400);
    const { data, error } = await db.from("participants").update(change).eq("id", body.participant_id)
      .select("enhance, writing_help").single();
    if (error) return json({ error: "Could not save the settings. Please try again." }, 503);
    return json(data);
  }
  if (!await matchesAccessCode(body?.code)) return json({ error: "That access code is incorrect." }, 403);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 100 || !["text-first", "video-first"].includes(body.order)) {
    return json({ error: "Enter a name or study alias and a study order." }, 400);
  }
  const id = crypto.randomUUID();
  const session = await issueSession(id);
  const enhance = await assignEnhance(body.enhance, name);
  const writing_help = OFFERED_STYLES.has(body.writing_help) ? body.writing_help : "off";
  const { error } = await db.from("participants").insert({ id, name, condition_order: body.order, enhance, writing_help });
  if (error) return json({ error: "Could not start the session. Please try again." }, 503);
  return json({ id, ...session, catalog: modelCatalog, enhance, writing_help });
});

/** Search-enhancement group (between subjects): "on" / "off" from the researcher's link, otherwise balanced. Real
 *  participants go to whichever group has fewer real participants so far; test sessions don't count. */
async function assignEnhance(choice: unknown, name: string): Promise<boolean> {
  if (choice === "on") return true;
  if (choice === "off") return false;
  if (/test/i.test(name)) return Math.random() < 0.5;
  const count = async (on: boolean) => {
    const { count } = await db.from("participants").select("id", { count: "exact", head: true })
      .eq("enhance", on).not("name", "ilike", "%test%");
    return count ?? 0;
  };
  const [on, off] = await Promise.all([count(true), count(false)]);
  return on === off ? Math.random() < 0.5 : on < off;
}
