// POST /functions/v1/analysis   (researchers only)
// header: x-admin-token: <ADMIN_TOKEN secret>
// body:   { "limit"?: number }   texts to code in this call (default 24, max 60)
// Returns every usable entry with its final rewrite, ratings and narrative codes (see migration 20261129000000),
// plus how many texts still need coding; the researcher page calls again until `pending` is 0.
// Each text is coded on its own, in shuffled batches, without saying whether it is an original thought or a
// rewrite or which version (text/video) it came from, so the codes can't favour either.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { selectModels } from "../_shared/llm.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const BATCH = 8;
const PARALLEL = 3;

// Absolutist words (Al-Mosaiwi & Johnstone, 2018, Clinical Psychological Science).
const ABSOLUTES = new RegExp(
  "\\b(absolutely|all|always|complete|completely|constant|constantly|definitely|entire|entirely|ever|every|everyone|" +
    "everybody|everything|full|fully|must|never|nobody|nothing|totally|whole)\\b",
  "gi",
);
const countAbsolutes = (t: string) => (t.match(ABSOLUTES) ?? []).length;

const SYSTEM = `You code short first-person statements from a psychology study for three narrative dimensions.
Each statement is a thought someone had about a setback (some are rewritten, more balanced versions). Code each
statement on its own, only from its words; do not guess what came before or after it.

permanence (0-3): how lasting and global the setback is made to sound.
  0 = clearly temporary, one-off or specific ("this time", "this interview")
  1 = mostly temporary, with a little general language
  2 = partly lasting or general ("usually", "I'm not great at this")
  3 = permanent and global ("never", "always", "everything", a fixed trait or verdict on life)
self_blame (0-3): how much the bad outcome is put down to the person's own flaws or worth.
  0 = causes placed in circumstances, other people, chance, or shared and balanced
  1 = mostly circumstances, some own part acknowledged without judging themself
  2 = mostly about themself, with some outside causes
  3 = entirely about their own inadequacy, worth or character ("I'm not good enough", "I'm a failure")
agency (0-3): sense of control or a way forward.
  0 = none: helpless, hopeless or no future step
  1 = vague hope with no action ("maybe it will get better")
  2 = some possible action or influence, stated generally ("I can keep trying")
  3 = a clear, concrete next step or choice ("I'll ask for feedback and apply again in spring")

Return ONLY JSON: {"codes": [{"id": "<id>", "permanence": n, "self_blame": n, "agency": n, "note": "<at most 15 words>"}]}
with one item per statement, using the ids given.`;

type Code = { id: string; permanence: number; self_blame: number; agency: number; note?: string };
type Item = { kind: "thought" | "rewrite"; source_id: string; text: string };

const clamp = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(3, Math.round(Number(v)))) : null);

type Models = NonNullable<ReturnType<typeof selectModels>>;

async function codeBatch(items: Item[], chatJSON: Models["chatJSON"], model: string) {
  // Short ids keep the model from mangling uuids.
  const ids = items.map((_, i) => `s${i + 1}`);
  const user = items.map((it, i) => `[${ids[i]}] ${it.text.replace(/\s+/g, " ").trim()}`).join("\n");
  const out = await chatJSON<{ codes: Code[] }>(
    [{ role: "system", content: SYSTEM }, { role: "user", content: `Statements:\n${user}` }],
    { temperature: 0, maxTokens: 1500 },
  );
  const byId = new Map((Array.isArray(out?.codes) ? out.codes : []).map((c) => [String(c?.id), c]));
  const rows = [];
  for (let i = 0; i < items.length; i++) {
    const c = byId.get(ids[i]);
    const p = clamp(c?.permanence), s = clamp(c?.self_blame), a = clamp(c?.agency);
    if (p === null || s === null || a === null) continue;
    rows.push({
      kind: items[i].kind,
      source_id: items[i].source_id,
      permanence: p,
      self_blame: s,
      agency: a,
      absolutes: countAbsolutes(items[i].text),
      note: typeof c?.note === "string" ? c.note.slice(0, 300) : null,
      model,
    });
  }
  if (rows.length) {
    const { error } = await supabase.from("narrative_codes").upsert(rows);
    if (error) throw error;
  }
  return rows.length;
}

// deno-lint-ignore no-explicit-any
async function all<T>(table: string, columns: string, filter?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(columns).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const adminToken = Deno.env.get("ADMIN_TOKEN");
  if (!adminToken || req.headers.get("x-admin-token") !== adminToken) return json({ error: "Forbidden" }, 403);
  const body = await req.json().catch(() => ({}));
  const limit = Math.max(0, Math.min(60, Number.isInteger(body?.limit) ? body.limit : 24));

  // One fixed coder for every text: OpenAI when it's configured, otherwise the default provider.
  const models = selectModels({ provider: "openai" }) ?? selectModels(null);
  if (!models) return json({ error: "No model is configured." }, 500);

  try {
    type P = { id: string; name: string; condition_order: string | null; created_at: string };
    type E = {
      id: string; participant_id: string | null; condition: "text" | "video"; round: number | null; scenario: string | null;
      thought: string; belief_before: number | null; analysis: { thinking_traps?: string[] } | null; created_at: string;
    };
    type R = { id: string; entry_id: string; attempt: number; rewrite: string; still_traps: string[]; assessment: string | null; created_at: string };
    type F = { entry_id: string; belief_after: number | null; belief_rewrite: number | null; created_at: string };
    type C = { kind: string; source_id: string; permanence: number; self_blame: number; agency: number; absolutes: number; note: string | null };

    const [participants, entries, rewrites, feedback, codes] = await Promise.all([
      all<P>("participants", "id, name, condition_order, created_at"),
      all<E>("entries", "id, participant_id, condition, round, scenario, thought, belief_before, analysis, created_at", (q) =>
        q.is("error", null).eq("crisis_flagged", false).not("reframe", "is", null)),
      all<R>("rewrites", "id, entry_id, attempt, rewrite, still_traps, assessment, created_at", (q) =>
        q.is("error", null).eq("crisis_flagged", false)),
      all<F>("feedback", "entry_id, belief_after, belief_rewrite, created_at"),
      all<C>("narrative_codes", "kind, source_id, permanence, self_blame, agency, absolutes, note"),
    ]);

    // The participant's last rewrite of each thought, and their latest ratings for it.
    const finalRewrite = new Map<string, R>();
    for (const r of rewrites) {
      const cur = finalRewrite.get(r.entry_id);
      if (!cur || r.attempt > cur.attempt || (r.attempt === cur.attempt && r.created_at > cur.created_at)) finalRewrite.set(r.entry_id, r);
    }
    const ratings = new Map<string, F>();
    for (const f of feedback) {
      const cur = ratings.get(f.entry_id);
      if (!cur || f.created_at > cur.created_at) ratings.set(f.entry_id, f);
    }
    const codeOf = new Map(codes.map((c) => [`${c.kind}:${c.source_id}`, c]));

    // Code what's missing, a few batches at a time, in shuffled order.
    const todo: Item[] = [];
    for (const e of entries) {
      if (!codeOf.has(`thought:${e.id}`)) todo.push({ kind: "thought", source_id: e.id, text: e.thought });
      const r = finalRewrite.get(e.id);
      if (r && !codeOf.has(`rewrite:${r.id}`)) todo.push({ kind: "rewrite", source_id: r.id, text: r.rewrite });
    }
    for (let i = todo.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [todo[i], todo[j]] = [todo[j], todo[i]];
    }
    const now = todo.slice(0, limit);
    const batches: Item[][] = [];
    for (let i = 0; i < now.length; i += BATCH) batches.push(now.slice(i, i + BATCH));
    let coded = 0;
    const failures: string[] = [];
    for (let i = 0; i < batches.length; i += PARALLEL) {
      const results = await Promise.allSettled(batches.slice(i, i + PARALLEL).map((b) => codeBatch(b, models.chatJSON, models.mainModel)));
      for (const r of results) {
        if (r.status === "fulfilled") coded += r.value;
        else failures.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
      }
    }
    if (coded) {
      for (const c of await all<C>("narrative_codes", "kind, source_id, permanence, self_blame, agency, absolutes, note")) {
        codeOf.set(`${c.kind}:${c.source_id}`, c);
      }
    }

    const people = new Map(participants.map((p) => [p.id, p]));
    const pick = (c: C | undefined) =>
      c && { permanence: c.permanence, self_blame: c.self_blame, agency: c.agency, absolutes: c.absolutes, note: c.note };
    const rows = entries.map((e) => {
      const r = finalRewrite.get(e.id);
      const f = ratings.get(e.id);
      const p = e.participant_id ? people.get(e.participant_id) : undefined;
      return {
        entry_id: e.id,
        participant_id: e.participant_id,
        participant: p?.name ?? null,
        condition: e.condition,
        round: e.round,
        scenario: e.scenario,
        created_at: e.created_at,
        thought: e.thought,
        rewrite: r?.rewrite ?? null,
        rewrite_assessment: r?.assessment ?? null,
        belief_before: e.belief_before,
        belief_after: f?.belief_after ?? null,
        belief_rewrite: f?.belief_rewrite ?? null,
        traps_before: (e.analysis?.thinking_traps ?? []).length,
        traps_after: r ? (r.still_traps ?? []).length : null,
        thought_codes: pick(codeOf.get(`thought:${e.id}`)),
        rewrite_codes: r ? pick(codeOf.get(`rewrite:${r.id}`)) : null,
      };
    });
    const pending = todo.length - coded;
    return json({ rows, pending, coded, coder: models.mainModel, ...(failures.length ? { failures: failures.slice(0, 3) } : {}) });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(message);
    return json({ error: "Analysis failed: " + message.slice(0, 300) }, 500);
  }
});
