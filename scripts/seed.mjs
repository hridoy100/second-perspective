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
//   YOUTUBE_API_KEY=<optional; stricter check that each clip's video can be played>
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
  let batch = BATCH;
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/index-segments`, {
      method: "POST",
      headers: { ...headers, "x-admin-token": ADMIN_TOKEN },
      body: JSON.stringify({ target, limit: batch }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 546 && ++failures <= 6) {
        batch = Math.max(1, Math.floor(batch / 2)); // long clips cost more; embed fewer per call
        console.log(`  hit the compute limit, retrying with ${batch} per call (${failures}/6)…`);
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
  // Some owners turn off playback on other websites; YouTube's oEmbed answers 401 for those. Such clips would show
  // participants an error instead of the video, so they are uploaded as unverified (hidden).
  // With YOUTUBE_API_KEY set, the YouTube Data API also catches private and age-restricted videos (1 quota unit).
  const embeddable = new Map();
  const canEmbed = async (videoId) => {
    if (!embeddable.has(videoId)) {
      const key = process.env.YOUTUBE_API_KEY;
      if (key) {
        const q = new URLSearchParams({ part: "status,contentDetails", id: videoId, key });
        const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?${q}`);
        const v = res.ok ? (await res.json()).items?.[0] : undefined;
        embeddable.set(videoId, res.ok
          ? Boolean(v && v.status?.privacyStatus === "public" && v.status?.embeddable &&
              v.contentDetails?.contentRating?.ytRating !== "ytAgeRestricted")
          : true); // API trouble: don't hide clips because of it; the oEmbed check below still runs
        if (res.ok) return embeddable.get(videoId);
      }
      const res = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${videoId}`);
      embeddable.set(videoId, res.status !== 401 && res.status !== 403 && res.status !== 404);
    }
    return embeddable.get(videoId);
  };
  for (const s of readJSON("../data/segments.json")) {
    if (String(s.id).startsWith("TEMPLATE")) continue;
    const missing = REQUIRED.filter((k) => s[k] === undefined || s[k] === "");
    if (missing.length) throw new Error(`${s.id ?? "(no id)"}: missing ${missing.join(", ")}`);
    if (!(s.end_seconds > s.start_seconds)) throw new Error(`${s.id}: end_seconds must be after start_seconds`);
    let verified = Boolean(s.verified);
    if (verified && !(await canEmbed(s.video_id))) {
      console.warn(`  ${s.id}: video ${s.video_id} can't be embedded (removed, private, or embedding disabled), so it stays hidden`);
      verified = false;
    }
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
      transcript_lines: s.transcript_lines ?? null, // [[seconds, text], ...] for exact moment timing
      arc: s.arc ?? null, // story stages + tone line for the player (scripts/arcs.py)
      verified,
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
  await syncWindows(rows.filter((r) => r.verified), new Set(rows.map((r) => r.id)));
}

// Transcript windows (see migration 20261128070000): 2-3 consecutive transcript lines, about 15-25 s, starting at
// every line, for each verified clip. Retrieval matches the participant's thought against these.
function buildWindows(seg) {
  const lines = (seg.transcript_lines ?? []).filter((l) => l[0] >= seg.start_seconds && l[0] < seg.end_seconds);
  const out = new Map();
  for (let i = 0; i < lines.length; i++) {
    let j = i;
    const endOf = (k) => (k + 1 < lines.length ? lines[k + 1][0] : seg.end_seconds);
    while (j + 1 < lines.length && j - i < 2 && endOf(j) - lines[i][0] < 15) j++;
    if (i === lines.length - 1 && i > 0) continue; // the last line alone is already inside the previous window
    const start = lines[i][0];
    const end = Math.max(start + 1, endOf(j));
    const text = lines.slice(i, j + 1).map((l) => l[1]).join(" ");
    out.set(`${seg.id}@${start}-${end}`, { id: `${seg.id}@${start}-${end}`, segment_id: seg.id, start_seconds: start, end_seconds: end, text });
  }
  return [...out.values()];
}

// `managed`: the clips in segments.json. Windows of other clips (approved in the discover review, not yet pulled into
// segments.json with `shortlist.py pull`) are left alone.
async function syncWindows(verified, managed) {
  const wanted = new Map(verified.flatMap(buildWindows).map((w) => [w.id, w]));
  const res = await fetch(`${SUPABASE_URL}/rest/v1/segment_windows?select=id,text,segment_id`, { headers });
  if (!res.ok) throw new Error(`Reading segment_windows failed: ${res.status} ${await res.text()}`);
  const rowsNow = await res.json();
  const existing = new Map(rowsNow.map((w) => [w.id, w.text]));
  const segmentOf = new Map(rowsNow.map((w) => [w.id, w.segment_id]));
  for (const id of existing.keys()) {
    if (wanted.has(id) || !managed.has(segmentOf.get(id))) continue;
    const del = await fetch(`${SUPABASE_URL}/rest/v1/segment_windows?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers });
    if (!del.ok) throw new Error(`Deleting window ${id} failed: ${del.status}`);
  }
  // New or changed windows get a fresh embedding; unchanged ones keep theirs.
  const changed = [...wanted.values()].filter((w) => existing.get(w.id) !== w.text).map((w) => ({ ...w, embedding: null }));
  if (changed.length) await upsert("segment_windows", changed);
  console.log(`Transcript windows: ${wanted.size} for ${verified.length} verified clips (${changed.length} new or changed). Embedding…`);
  await embedAll("windows");
}
console.log("Done.");
