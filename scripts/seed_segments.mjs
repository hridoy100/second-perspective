#!/usr/bin/env node
// Upload data/segments.json to Supabase and (re)compute embeddings.
//
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<service_role or sb_secret_ key> \
//   ADMIN_TOKEN=<same as the function secret> \
//   node scripts/seed_segments.mjs
//
// No npm install needed (Node 18+). Never commit these keys.

import { readFileSync } from "node:fs";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: KEY, ADMIN_TOKEN } = process.env;
if (!SUPABASE_URL || !KEY || !ADMIN_TOKEN) {
  console.error("Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ADMIN_TOKEN.");
  process.exit(1);
}

const REQUIRED = ["id", "video_id", "channel", "title", "start_seconds", "end_seconds", "challenge", "summary"];
const segments = JSON.parse(readFileSync(new URL("../data/segments.json", import.meta.url), "utf8"));

const rows = [];
for (const s of segments) {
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
    embedding: null, // forces re-embedding below so vectors always match the current text
    updated_at: new Date().toISOString(),
  });
}
if (!rows.length) {
  console.log("No segments to upload (only the template is present).");
  process.exit(0);
}

// New-style sb_secret_ keys go only in `apikey`; legacy JWT keys also go in Authorization.
const headers = { apikey: KEY, "Content-Type": "application/json" };
if (KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${KEY}`;

const up = await fetch(`${SUPABASE_URL}/rest/v1/segments?on_conflict=id`, {
  method: "POST",
  headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
  body: JSON.stringify(rows),
});
if (!up.ok) throw new Error(`Upsert failed: ${up.status} ${await up.text()}`);
console.log(`Upserted ${rows.length} segments (${rows.filter((r) => r.verified).length} verified).`);

const idx = await fetch(`${SUPABASE_URL}/functions/v1/index-segments`, {
  method: "POST",
  headers: { ...headers, "x-admin-token": ADMIN_TOKEN },
  body: JSON.stringify({}),
});
console.log("Embedding:", idx.status, await idx.text());
