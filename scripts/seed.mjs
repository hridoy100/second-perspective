#!/usr/bin/env node
// Upload curated data to Supabase and compute embeddings.
//
//   node scripts/seed.mjs              # data/segments.json (run after every curation change)
//   node scripts/seed.mjs --examples   # data/reframing_examples.json (once, after `db push`)
//
// Needs env vars (never commit them):
//   SUPABASE_URL=https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<service_role or sb_secret_ key>
//   ADMIN_TOKEN=<same value as the function secret>
// No npm install needed (Node 18+).

import { readFileSync } from "node:fs";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: KEY, ADMIN_TOKEN } = process.env;
if (!SUPABASE_URL || !KEY || !ADMIN_TOKEN) {
  console.error("Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ADMIN_TOKEN.");
  process.exit(1);
}
const examplesMode = process.argv.includes("--examples");

// New-style sb_secret_ keys go only in `apikey`; legacy JWT keys also go in Authorization.
const headers = { apikey: KEY, "Content-Type": "application/json" };
if (KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${KEY}`;

const readJSON = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

async function upsert(table, rows) {
  for (let i = 0; i < rows.length; i += 100) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?on_conflict=id`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows.slice(i, i + 100)),
    });
    if (!res.ok) throw new Error(`Upsert into ${table} failed: ${res.status} ${await res.text()}`);
  }
}

// Free-tier Edge Functions have a small CPU budget per call, so embed a few rows at a time
// and retry when a call is cut off (HTTP 546 WORKER_RESOURCE_LIMIT).
const BATCH = Number(process.env.EMBED_BATCH) || 5;

async function embedAll(target) {
  let failures = 0;
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/index-segments`, {
      method: "POST",
      headers: { ...headers, "x-admin-token": ADMIN_TOKEN },
      body: JSON.stringify({ target, limit: BATCH }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 546 && ++failures <= 5) {
        console.log(`  hit the compute limit, retrying (${failures}/5)…`);
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw new Error(`Embedding failed: ${res.status} ${JSON.stringify(body)}`);
    }
    failures = 0;
    console.log(`  embedded ${body.indexed}, ${body.remaining} left`);
    if (!body.remaining || !body.indexed) return;
  }
}

if (examplesMode) {
  const rows = readJSON("../data/reframing_examples.json").map((e) => ({
    id: e.id,
    situation: e.situation,
    thought: e.thought,
    reframes: e.reframes,
    thinking_traps: e.thinking_traps,
    embedding: null,
  }));
  await upsert("reframing_examples", rows);
  console.log(`Upserted ${rows.length} expert reframing examples. Embedding…`);
  await embedAll("examples");
} else {
  const REQUIRED = ["id", "video_id", "channel", "title", "start_seconds", "end_seconds", "challenge", "summary"];
  const rows = [];
  for (const s of readJSON("../data/segments.json")) {
    if (String(s.id).startsWith("TEMPLATE")) continue;
    const missing = REQUIRED.filter((k) => s[k] === undefined || s[k] === "");
    if (missing.length) throw new Error(`${s.id ?? "(no id)"}: missing ${missing.join(", ")}`);
    if (!(s.end_seconds > s.start_seconds)) throw new Error(`${s.id}: end_seconds must be after start_seconds`);
    rows.push({
      id: s.id,
      video_id: s.video_id,
      channel: s.channel,
      title: s.title,
      start_seconds: s.start_seconds,
      end_seconds: s.end_seconds,
      speaker_context: s.speaker_context ?? null,
      challenge: s.challenge,
      how_they_coped: s.how_they_coped ?? null,
      summary: s.summary,
      themes: s.themes ?? [],
      thinking_traps: s.thinking_traps ?? [],
      content_warnings: s.content_warnings ?? [],
      transcript_excerpt: s.transcript_excerpt ?? null,
      verified: Boolean(s.verified),
      embedding: null, // re-embed so vectors always match the current text
      updated_at: new Date().toISOString(),
    });
  }
  if (!rows.length) {
    console.log("No segments to upload (only the template is present).");
    process.exit(0);
  }
  await upsert("segments", rows);
  console.log(`Upserted ${rows.length} segments (${rows.filter((r) => r.verified).length} verified). Embedding…`);
  await embedAll("segments");
}
console.log("Done.");
