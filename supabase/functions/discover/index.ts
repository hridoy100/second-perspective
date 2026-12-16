// POST /functions/v1/discover   (researchers and the reframe function only; header x-admin-token: <ADMIN_TOKEN>)
// Finds new YouTube videos for gaps in the clip library. Nothing found here is shown to participants until a
// researcher approves it, which copies the clip into `segments` as verified (see the "review" action).
//
//   { action: "gap", entry_id?, scenario, concern, themes, chapters }   (sent by reframe when a storyline has a gap)
//   { action: "search", scenario, chapters? }                           (researcher: "Find videos now")
//       -> records the gap, then in the background: the AI writes 3 searches from the situation card, concern and
//          themes (never the participant's words), the YouTube Data API finds public, embeddable English videos
//          that aren't age-restricted, and new ones are queued for a transcript.
//   { action: "queue" }                                -> videos waiting for a transcript (scripts/shortlist.py discovered)
//   { action: "transcript", video_id, rows | unavailable }
//       -> rows = [{start, text, duration}] from the researcher's machine. The AI reads the most relevant pieces with
//          the same judge as scripts/shortlist.py, labels each fitting moment's story arc (scripts/arcs.py), and
//          stores the moments as candidates.
//   { action: "list" }                                 -> candidates waiting for review, videos waiting for a transcript, recent gaps
//   { action: "review", id, decision: "approve" | "reject", start_seconds?, end_seconds? }
//   { action: "approved" }                             -> approved clips, for `shortlist.py pull` (keeps data/segments.json in step)
// Transcripts are not downloaded here: YouTube offers no caption download for other people's videos through its API.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { embed } from "../_shared/embed.ts";
import { selectModels } from "../_shared/llm.ts";
import {
  ARC_STAGES, ARC_SYSTEM, buildWindows, CARDS, JUDGE_SYSTEM, queryMessages, segmentText, STEP, THEMES, TRAPS, triageMessages,
  WINDOW,
} from "../_shared/discovery.ts";
import { FIELDS } from "../_shared/support.ts";

// Supabase's runtime global for work that continues after the response is sent.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const YOUTUBE_KEY = Deno.env.get("YOUTUBE_API_KEY") ?? "";
const CHAPTERS = new Set(["felt", "turn", "helped"]);
/** Gaps searched per day: each costs 3 YouTube searches (300 of the API's 10,000 daily quota units). */
const DAILY_SEARCHES = 20;
const VIDEOS_PER_GAP = 6;
const PIECES_PER_VIDEO = 3;
const MIN_SCORE = 3;

type ChatJSON = NonNullable<ReturnType<typeof selectModels>>["chatJSON"];
type Row = { start: number; text: string; duration?: number };
type Gap = { id: number; scenario: string | null; concern: string | null; themes: string[]; chapters: string[]; field: string | null };

// YouTube titles and transcripts arrive HTML-escaped ("Rejection &amp; Rebounds").
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
const unescape = (x: string) =>
  x.replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)));
const clean = (v: unknown, n: number) => unescape(String(v ?? "")).replace(/\s+/g, " ").trim().slice(0, n);
// A safety net under the judge's "safe" answer: never propose a moment that talks about these.
const UNSAFE = /\b(drugs?|addict(ed|ion)?|overdos\w*|cocaine|heroin|opioids?|pills|suicid\w*|kill(s|ed|ing)? (my|him|her|them)sel(f|ves)|end(ed|ing)? (my|his|her|their) life|self[- ]harm|cutting myself|abus(e|ed|ive)|rap(e|ed)|assault\w*|violen(t|ce))\b/i;
const list = (v: unknown, allowed: string[] | null, n: number) =>
  (Array.isArray(v) ? v : []).map((x) => clean(x, 60)).filter((x) => x && (!allowed || allowed.includes(x))).slice(0, n);

// ------------------------------------------------------------------ search

async function youtube(path: string, params: Record<string, string>) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: YOUTUBE_KEY })}`);
  if (!res.ok) throw new Error(`YouTube ${path}: HTTP ${res.status}`);
  return await res.json();
}

/** ISO 8601 duration (PT1H2M3S) in seconds. */
function seconds(d: string) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d ?? "");
  return m ? (Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) : 0;
}

async function searchGap(chatJSON: ChatJSON, gap: Gap) {
  try {
    if (!YOUTUBE_KEY) throw new Error("YOUTUBE_API_KEY is not set for the functions.");
    const card = gap.scenario ? CARDS[gap.scenario] : undefined;
    const q = await chatJSON<{ queries?: unknown }>(queryMessages(gap), { temperature: 0.4, maxTokens: 300 });
    const queries = list(q?.queries, null, 3).map((x) => x.slice(0, 80));
    if (!queries.length) throw new Error("The AI wrote no searches.");
    const found = new Map<string, string>(); // video id -> search
    for (const query of queries) {
      const r = await youtube("search", {
        part: "snippet", type: "video", q: query, maxResults: "25", videoEmbeddable: "true",
        relevanceLanguage: "en", safeSearch: "strict",
      });
      for (const it of r.items ?? []) if (it.id?.videoId && !found.has(it.id.videoId)) found.set(it.id.videoId, query);
    }
    // Leave out videos already in the library or suggested before.
    const ids = [...found.keys()];
    const [{ data: known }, { data: inLibrary }] = await Promise.all([
      supabase.from("discovered_videos").select("video_id").in("video_id", ids),
      supabase.from("segments").select("video_id").in("video_id", ids),
    ]);
    const skip = new Set([...(known ?? []), ...(inLibrary ?? [])].map((r) => r.video_id as string));
    const fresh = ids.filter((id) => !skip.has(id)).slice(0, 50); // videos.list takes 50 ids a call
    // Playable ones only: public, embeddable, not age-restricted, 2-45 minutes.
    const playable: { id: string; title: string; channel: string; duration: number; description: string }[] = [];
    if (fresh.length) {
      const v = await youtube("videos", { part: "snippet,status,contentDetails", id: fresh.join(",") });
      for (const it of v.items ?? []) {
        const duration = seconds(it.contentDetails?.duration);
        if (it.status?.privacyStatus !== "public" || !it.status?.embeddable ||
          it.contentDetails?.contentRating?.ytRating === "ytAgeRestricted" || duration < 120 || duration > 45 * 60) continue;
        playable.push({
          id: it.id, title: clean(it.snippet?.title, 200), channel: clean(it.snippet?.channelTitle, 120), duration,
          description: clean(it.snippet?.description, 200),
        });
      }
    }
    // The AI keeps the videos most likely to hold someone's own story (advice videos rarely do), as `shortlist.py
    // search` does. Without an answer, take them in turn from each search so no one search fills the list.
    let chosen: { id: string; why: string }[] = [];
    if (playable.length) {
      const t = await chatJSON<{ keep?: { id?: string; why?: string }[] }>(
        triageMessages((card?.about ?? "a personal setback") + (gap.field ? ` Prefer stories from ${gap.field}.` : ""), VIDEOS_PER_GAP,
          playable.map((p) => ({ id: p.id, channel: p.channel, minutes: Math.round(p.duration / 60), title: p.title, description: p.description }))),
        { temperature: 0, maxTokens: 600 },
      ).catch(() => null);
      const valid = new Set(playable.map((p) => p.id));
      chosen = (Array.isArray(t?.keep) ? t.keep : [])
        .filter((k) => typeof k?.id === "string" && valid.has(k.id))
        .map((k) => ({ id: k.id as string, why: clean(k.why, 120) }))
        .filter((k, i, all) => all.findIndex((x) => x.id === k.id) === i)
        .slice(0, VIDEOS_PER_GAP);
      if (!t) {
        const byQuery = queries.map((q) => playable.filter((p) => found.get(p.id) === q));
        for (let i = 0; chosen.length < VIDEOS_PER_GAP && byQuery.some((l) => l[i]); i++) {
          for (const l of byQuery) if (l[i] && chosen.length < VIDEOS_PER_GAP) chosen.push({ id: l[i].id, why: "" });
        }
      }
    }
    const byId = new Map(playable.map((p) => [p.id, p]));
    const rows = chosen.map((k) => {
      const p = byId.get(k.id)!;
      return { video_id: p.id, gap_id: gap.id, title: p.title, channel: p.channel, duration: p.duration, found_by: found.get(p.id), note: k.why || null };
    });
    if (rows.length) {
      const { error } = await supabase.from("discovered_videos").upsert(rows, { onConflict: "video_id", ignoreDuplicates: true });
      if (error) throw error;
    }
    await supabase.from("video_gaps").update({ status: "searched", queries, note: `${rows.length} new videos queued` }).eq("id", gap.id);
  } catch (e) {
    await supabase.from("video_gaps").update({ status: "failed", note: clean(e instanceof Error ? e.message : e, 300) }).eq("id", gap.id);
  }
}

async function recordGap(chatJSON: ChatJSON, body: Record<string, unknown>, source: "participant" | "researcher") {
  const scenario = typeof body.scenario === "string" && CARDS[body.scenario] ? body.scenario : null;
  const concern = typeof body.concern === "string" ? clean(body.concern, 40) : null;
  const chapters = list(body.chapters, [...CHAPTERS], 3);
  const gap = {
    entry_id: typeof body.entry_id === "string" ? body.entry_id : null,
    source, scenario, concern, themes: list(body.themes, THEMES, 3), chapters: chapters.length ? chapters : [...CHAPTERS],
    // Only a fixed field label is kept (see FIELDS): never participant text.
    field: FIELDS.find((f) => f.label === body.field)?.label ?? null,
  };
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase.from("video_gaps").select("id", { count: "exact", head: true })
    .gte("created_at", since).eq("status", "searched");
  let skipped: string | null = (count ?? 0) >= DAILY_SEARCHES ? `daily limit of ${DAILY_SEARCHES} searches reached` : null;
  if (!skipped && source === "participant") {
    // The same gap again within a day: searching again would mostly find the same videos.
    let q = supabase.from("video_gaps").select("id").gte("created_at", since).in("status", ["new", "searched"])
      .contains("chapters", gap.chapters).containedBy("chapters", gap.chapters);
    q = scenario ? q.eq("scenario", scenario) : q.is("scenario", null);
    q = concern ? q.eq("concern", concern) : q.is("concern", null);
    q = gap.field ? q.eq("field", gap.field) : q.is("field", null);
    const { data } = await q.limit(1);
    if (data?.length) skipped = "same gap searched in the last day";
  }
  const { data, error } = await supabase.from("video_gaps")
    .insert({ ...gap, status: skipped ? "skipped" : "new", note: skipped }).select("id").single();
  if (error) throw error;
  if (!skipped) EdgeRuntime.waitUntil(searchGap(chatJSON, { id: data.id, ...gap }));
  return { gap_id: data.id, searching: !skipped, note: skipped };
}

// ------------------------------------------------------------------ transcripts

/** Story stages and a tone value per line, as scripts/arcs.py labels them. */
async function labelArc(chatJSON: ChatJSON, c: { speaker_context: string; summary: string; start: number; end: number; lines: [number, string][] }) {
  if (c.lines.length < 2) return null;
  const text = c.lines.map(([t, x]) => `[${t}] ${x}`).join("\n");
  const res = await chatJSON<{ stages?: { stage?: string; start?: number }[]; tone?: { t?: number; v?: number }[] }>([
    { role: "system", content: ARC_SYSTEM },
    { role: "user", content: `Clip: ${c.speaker_context}\nSummary: ${c.summary}\n\nTranscript lines:\n${text}` },
  ], { temperature: 0, maxTokens: 2500 });
  const times = c.lines.map(([t]) => t);
  const snap = (s: number) => times.reduce((best, t) => (Math.abs(t - s) < Math.abs(best - s) ? t : best), times[0]);
  let stages: { stage: string; start: number }[] = [];
  for (const st of res?.stages ?? []) {
    const name = String(st?.stage ?? "").trim().toLowerCase().replace(/ /g, "_");
    if (!(ARC_STAGES as readonly string[]).includes(name) || typeof st?.start !== "number") continue;
    const start = snap(st.start);
    const last = stages[stages.length - 1];
    if (last && (start <= last.start || last.stage === name)) continue;
    stages.push({ stage: name, start });
  }
  if (!stages.length) return null;
  stages[0].start = c.start;
  // Merge stages shorter than 6 s into a neighbour, then join neighbours with the same name (arcs.py `tidy`).
  let changed = true;
  while (changed && stages.length > 1) {
    changed = false;
    for (let i = 0; i < stages.length; i++) {
      const next = stages[i + 1]?.start ?? c.end;
      if (next - stages[i].start < 6) {
        if (i === 0) stages[1].start = stages[0].start;
        stages.splice(i, 1);
        changed = true;
        break;
      }
    }
    stages = stages.filter((s, i) => i === 0 || s.stage !== stages[i - 1].stage);
  }
  const given = new Map<number, number>();
  for (const x of res?.tone ?? []) {
    if (typeof x?.t === "number" && typeof x?.v === "number") given.set(snap(x.t), Math.max(-2, Math.min(2, Math.round(x.v))));
  }
  let last = 0;
  const tone = times.map((t) => [t, (last = given.get(t) ?? last)]);
  return { stages, tone, model: "discover", reviewed: false };
}

// Common words that say nothing about the topic.
const STOP = new Set(["that", "this", "with", "from", "have", "what", "when", "about", "after", "into", "your", "they",
  "their", "them", "were", "been", "being", "just", "like", "then", "than", "there", "would", "could", "should", "story",
  "stories", "someone", "person", "people", "video", "videos", "felt", "feel", "feeling", "how", "moved", "kept", "got"]);

async function scanTranscript(chatJSON: ChatJSON, videoId: string, rows: Row[]) {
  const { data: video } = await supabase.from("discovered_videos").select("*").eq("video_id", videoId).maybeSingle();
  if (!video) return { error: "Unknown video." };
  const { data: gap } = video.gap_id ? await supabase.from("video_gaps").select("*").eq("id", video.gap_id).maybeSingle() : { data: null };
  const card = gap?.scenario ? CARDS[gap.scenario] : undefined;
  const lines = rows
    .filter((r) => Number.isFinite(r.start) && typeof r.text === "string" && r.text.trim())
    .map((r) => [Math.floor(r.start), clean(r.text, 400)] as [number, string]);
  if (lines.length < 5) {
    await supabase.from("discovered_videos").update({ status: "no_transcript" }).eq("video_id", videoId);
    return { candidates: 0, note: "transcript too short" };
  }
  // Pieces of WINDOW seconds every STEP seconds, ranked by how many of the gap's search words and card words they use,
  // plus how much the speaker says "I": personal stories do. Plain word counts, not the embedding model: embedding
  // every piece of a long video in one request runs the function out of compute. The AI judge reads the top pieces.
  const end = lines[lines.length - 1][0] + 5;
  const words = (x: string) => x.toLowerCase().match(/[a-z']+/g) ?? [];
  const topic = new Set(
    [...(gap?.queries ?? []), card?.about ?? ""].flatMap(words).filter((w: string) => w.length > 3 && !STOP.has(w)),
  );
  const pieces: { t: number; lines: [number, string][]; score: number }[] = [];
  for (let t = 0; t < end; t += STEP) {
    const ls = lines.filter(([s]) => s >= t && s < t + WINDOW);
    if (ls.length < 3) continue;
    const ws = words(ls.map(([, x]) => x).join(" "));
    const hits = new Set(ws.filter((w) => topic.has(w))).size / Math.max(1, Math.min(topic.size, 12));
    const firstPerson = ws.filter((w) => /^(i|i'm|i've|i'd|my|me|myself)$/.test(w)).length / Math.max(1, ws.length);
    pieces.push({ t, lines: ls, score: Math.min(hits, 1) + 4 * Math.min(firstPerson, 0.1) });
  }
  const chosen = pieces.sort((a, b) => b.score - a.score)
    .filter((p, i, all) => all.slice(0, i).every((q) => Math.abs(q.t - p.t) >= WINDOW / 2))
    .slice(0, PIECES_PER_VIDEO);

  const judged = await Promise.all(chosen.map(async (p) => {
    const user = `Video: ${video.title} (${video.channel})\n` +
      (gap?.scenario
        ? `It was found by a search for the "${gap.scenario}" card. Label it with the card it really fits: another card if that ` +
          `fits better, and fits=false if it fits none (a rejection from an investor or a sports career is not an internship).\n`
        : "") +
      `\nTranscript piece:\n` +
      p.lines.map(([t, x]) => `[${t}] ${x}`).join("\n");
    try {
      return await chatJSON<Record<string, unknown>>([{ role: "system", content: JUDGE_SYSTEM }, { role: "user", content: user }],
        { temperature: 0, maxTokens: 900 });
    } catch {
      return null;
    }
  }));

  const { data: existing } = await supabase.from("video_candidates").select("start_seconds, end_seconds").eq("video_id", videoId);
  const taken = [...(existing ?? [])] as { start_seconds: number; end_seconds: number }[];
  let added = 0;
  for (const r of judged) {
    const score = Number(r?.score);
    if (!r?.fits || r.safe !== true || !(score >= MIN_SCORE)) continue;
    const start = Math.max(0, Math.floor(Number(r.start)));
    let stop = Math.floor(Number(r.end));
    if (!Number.isFinite(start) || !Number.isFinite(stop)) continue;
    stop = Math.min(stop + 8, start + 150); // the judge gives the last line's start; keep that line
    if (stop - start < 20 || taken.some((x) => x.start_seconds < stop && start < x.end_seconds)) continue;
    const inClip = lines.filter(([s]) => s >= start - 3 && s < stop);
    const speaker = clean(r.speaker_context, 200);
    const summary = clean(r.summary, 800);
    const challenge = clean(r.challenge, 300);
    if (!summary || !challenge) continue;
    if (UNSAFE.test([summary, challenge, clean(r.how_they_coped, 300), ...inClip.map(([, x]) => x)].join(" "))) continue;
    const arc = await labelArc(chatJSON, { speaker_context: speaker || video.title, summary, start, end: stop, lines: inClip })
      .catch(() => null);
    const { error } = await supabase.from("video_candidates").insert({
      id: `yt_${videoId}_${start}`, video_id: videoId, gap_id: video.gap_id,
      scenario: typeof r.scenario === "string" && CARDS[r.scenario] ? r.scenario : gap?.scenario ?? null,
      score, safe: true, reason: clean(r.reason, 300), channel: video.channel, title: video.title,
      start_seconds: start, end_seconds: stop, speaker_context: speaker || null, challenge,
      how_they_coped: clean(r.how_they_coped, 300) || null, summary,
      themes: list(r.themes, THEMES, 3), thinking_traps: list(r.thinking_traps, TRAPS, 2),
      content_warnings: list(r.content_warnings, null, 4),
      transcript_excerpt: inClip.map(([, x]) => x).join(" ").replace(/\[\s*__\s*\]/g, "[bleep]").slice(0, 3000),
      transcript_lines: inClip, arc,
    });
    if (!error) {
      added++;
      taken.push({ start_seconds: start, end_seconds: stop });
    }
  }
  await supabase.from("discovered_videos").update({ status: added ? "scanned" : "no_fit", transcript: rows.slice(0, 4000) })
    .eq("video_id", videoId);
  return { candidates: added, pieces: chosen.length };
}

// ------------------------------------------------------------------ review

async function approve(id: string, body: Record<string, unknown>) {
  const { data: c } = await supabase.from("video_candidates").select("*").eq("id", id).maybeSingle();
  if (!c) return json({ error: "Unknown candidate." }, 404);
  const start = Number.isInteger(body.start_seconds) ? Number(body.start_seconds) : c.start_seconds;
  const end = Number.isInteger(body.end_seconds) ? Number(body.end_seconds) : c.end_seconds;
  if (!(start >= 0 && end > start + 5)) return json({ error: "The end must be after the start." }, 400);
  const { data: video } = await supabase.from("discovered_videos").select("transcript").eq("video_id", c.video_id).maybeSingle();
  // The lines again from the stored transcript (the reviewer may have changed the times), plus up to a minute after the
  // end so a storyline moment near the end can run on until the speaker finishes the thought.
  const lines: [number, string][] = Array.isArray(video?.transcript)
    ? (video.transcript as Row[]).filter((r) => r.start >= start - 3 && r.start < end + 60).map((r) => [Math.floor(r.start), clean(r.text, 400)])
    : c.transcript_lines ?? [];
  const inClip = lines.filter(([t]) => t < end);
  const seg = {
    id: c.id, video_id: c.video_id, channel: c.channel, title: c.title, start_seconds: start, end_seconds: end,
    speaker_context: c.speaker_context, challenge: c.challenge, how_they_coped: c.how_they_coped, summary: c.summary,
    themes: c.themes, thinking_traps: c.thinking_traps, content_warnings: c.content_warnings,
    transcript_excerpt: inClip.length ? inClip.map(([, x]) => x).join(" ").slice(0, 3000) : c.transcript_excerpt,
    transcript_lines: lines,
    arc: c.arc && start === c.start_seconds && end === c.end_seconds ? c.arc : (c.arc ? { ...c.arc, stages: [{ ...c.arc.stages[0], start }, ...c.arc.stages.slice(1).filter((s: { start: number }) => s.start > start && s.start < end)] } : null),
    verified: true,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("segments").upsert({ ...seg, embedding: JSON.stringify(await embed(segmentText(seg))) });
  if (error) return json({ error: error.message }, 500);
  // Its transcript windows, embedded now so the clip can be found from the next request on.
  await supabase.from("segment_windows").delete().eq("segment_id", seg.id);
  const windows = buildWindows(seg);
  for (const w of windows) {
    const { error: wErr } = await supabase.from("segment_windows").insert({ ...w, embedding: JSON.stringify(await embed(w.text)) });
    if (wErr) return json({ error: wErr.message }, 500);
  }
  await supabase.from("video_candidates")
    .update({ status: "approved", reviewed_at: new Date().toISOString(), start_seconds: start, end_seconds: end })
    .eq("id", id);
  return json({ approved: id, windows: windows.length });
}

// ------------------------------------------------------------------ entry point

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const adminToken = Deno.env.get("ADMIN_TOKEN");
  if (!adminToken || req.headers.get("x-admin-token") !== adminToken) return json({ error: "Forbidden" }, 403);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const models = selectModels({ provider: "openai" }) ?? selectModels(null);
  if (!models) return json({ error: "No AI model is configured." }, 500);
  const { chatJSON } = models;

  try {
    switch (body.action) {
      case "gap":
        return json(await recordGap(chatJSON, body, "participant"));
      case "search":
        return json(await recordGap(chatJSON, body, "researcher"));
      case "queue": {
        const { data } = await supabase.from("discovered_videos").select("video_id, title, channel, duration, found_by")
          .eq("status", "needs_transcript").order("created_at").limit(50);
        return json({ videos: data ?? [] });
      }
      case "transcript": {
        const videoId = String(body.video_id ?? "");
        if (body.unavailable === true) {
          await supabase.from("discovered_videos").update({ status: "no_transcript" }).eq("video_id", videoId);
          return json({ ok: true });
        }
        const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 4000).map((r) => ({
          start: Number((r as Row)?.start), text: String((r as Row)?.text ?? ""), duration: Number((r as Row)?.duration ?? 0),
        }));
        return json(await scanTranscript(chatJSON, videoId, rows));
      }
      case "list": {
        const [cands, waiting, gaps] = await Promise.all([
          supabase.from("video_candidates").select("*, gap:video_gaps(scenario, concern, chapters, source)")
            .eq("status", "pending").order("score", { ascending: false }).limit(60),
          supabase.from("discovered_videos").select("video_id, title, channel, duration, found_by, note, created_at")
            .eq("status", "needs_transcript").order("created_at").limit(60),
          supabase.from("video_gaps").select("id, created_at, source, scenario, concern, field, chapters, status, queries, note")
            .order("created_at", { ascending: false }).limit(25),
        ]);
        return json({ candidates: cands.data ?? [], waiting: waiting.data ?? [], gaps: gaps.data ?? [] });
      }
      case "review": {
        const id = String(body.id ?? "");
        if (body.decision === "approve") return await approve(id, body);
        if (body.decision === "reject") {
          await supabase.from("video_candidates").update({ status: "rejected", reviewed_at: new Date().toISOString() }).eq("id", id);
          return json({ rejected: id });
        }
        return json({ error: "Choose approve or reject." }, 400);
      }
      case "skip_video": {
        await supabase.from("discovered_videos").update({ status: "skipped" }).eq("video_id", String(body.video_id ?? ""));
        return json({ ok: true });
      }
      case "approved": {
        const { data } = await supabase.from("video_candidates").select("id").eq("status", "approved");
        const ids = (data ?? []).map((r) => r.id);
        const { data: segs } = ids.length
          ? await supabase.from("segments").select("id, video_id, channel, title, start_seconds, end_seconds, speaker_context, challenge, how_they_coped, summary, themes, thinking_traps, content_warnings, transcript_excerpt, transcript_lines, arc, verified").in("id", ids)
          : { data: [] };
        return json({ segments: segs ?? [] });
      }
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: clean(e instanceof Error ? e.message : e, 300) }, 500);
  }
});
