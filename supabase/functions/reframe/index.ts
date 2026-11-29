// POST /functions/v1/reframe
// body: { participant_id, condition: "text" | "video", round?: 1 | 2, scenario?, situation, thought,
//         emotion?, emotions?: [{emotion, intensity}], belief_before?: 1-10, emotion_before?: 1-10 }
// Generates a reframe, and in the video condition also retrieves + explains 1-3 segments with focus_parts.
// Retrieval matches what the participant wrote against short windows of each verified clip's transcript, and
// weights each rated emotion by its severity (see rankSegments).
// Every request is stored in `entries` (service role) and the new entry id is returned.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { selectModels } from "../_shared/llm.ts";
import { hasSession } from "../_shared/access.ts";
import { embed } from "../_shared/embed.ts";
import { isCrisis } from "../_shared/safety.ts";
import {
  analyzeAndReframeMessages,
  explainMessages,
  THINKING_TRAPS,
  type Candidate,
  type EmotionSeverity,
  type ExpertReference,
} from "../_shared/prompts.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

type FocusKind = "reflection" | "learning" | "improvement";
type RawFocusPart = {
  kind?: string;
  title?: string;
  target_emotion?: string;
  takeaway?: string;
  quote?: string;
};
type TrapHint = { trap?: string; words?: string; question?: string };
type StoryBeats = { setback: string; low_point: string; turning_point: string; next_step: string };
type Analysis = {
  summary: string; themes: string[]; thinking_traps: string[]; trap_hints?: TrapHint[]; reframe: string; story?: Partial<StoryBeats>;
};

/** The four story labels for the participant's story picture, or null if the model skipped a required one. */
function storyBeats(s: Partial<StoryBeats> | undefined): StoryBeats | null {
  const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().replace(/[.。]+$/, "").slice(0, 70);
  const out = {
    setback: clean(s?.setback),
    low_point: clean(s?.low_point).replace(/^["“'‘]|["”'’]$/g, ""),
    turning_point: clean(s?.turning_point),
    next_step: clean(s?.next_step),
  };
  return out.setback && out.low_point && out.turning_point ? out : null;
}
type Picks = { picks: { id: string; why: string; focus_parts?: RawFocusPart[] }[] };
// Cosine similarity (gte-small) above which the closest verified clip is shown even if the model picked none.
const FALLBACK_SIMILARITY = 0.85;
const VALID_KINDS = new Set<FocusKind>(["reflection", "learning", "improvement"]);

type SegmentCandidate = Candidate & {
  video_id: string;
  similarity: number;
  start_seconds: number;
  end_seconds: number;
  transcript_lines?: [number, string][] | null;
};

// Retrieval, per verified clip:
//   score = WORDS_WEIGHT   * rel(how closely the clip's best transcript moments match the participant's own words)
//         + EMOTION_WEIGHT * sum over rated emotions of (intensity / total intensity) * rel(best moment for that emotion)
//         + TOPIC_WEIGHT   * rel(whole-clip match to situation + thought)
// "Moments" are 15-25 s transcript windows (segment_windows). Matching the participant's words against what the
// speaker actually says, rather than one summary per clip, is what lets different thoughts reach different clips:
// the situation text of a preset scenario is the same for everyone, so it only gets a small weight. rel() rescales
// each score to 0-1 across the verified clips (min-max), because gte-small's raw similarities sit close together.
const WORDS_WEIGHT = 0.55;
const EMOTION_WEIGHT = 0.3;
const TOPIC_WEIGHT = 0.15;
const MAX_EMOTION_QUERIES = 3;
// Variety: clips this participant has already been shown lose SEEN_PENALTY, and at most PER_VIDEO clips from one
// video reach the AI (and the screen), so one well-matching video can't fill every slot every time.
const SEEN_PENALTY = 0.3;
const PER_VIDEO = 2;
const MAX_CANDIDATES = 6;
const MAX_SHOWN = 3;
const SEGMENT_COLUMNS =
  "id, video_id, channel, title, start_seconds, end_seconds, speaker_context, challenge, how_they_coped, summary, " +
  "themes, thinking_traps, content_warnings, transcript_excerpt, transcript_lines, arc, embedding";

type Moment = { start_seconds: number; end_seconds: number; text: string; similarity: number };
type WindowRow = { segment_id: string; start_seconds: number; end_seconds: number; text: string; similarity: number };

type Ranked = SegmentCandidate & {
  /** Combined relevance, 0-1. */
  relevance: number;
  /** How closely the clip's best transcript moments match the participant's words (raw cosine). */
  words_similarity: number;
  /** The transcript window closest to what the participant wrote. */
  best_match: Moment | null;
  /** Shown to this participant before. */
  seen: boolean;
  /** relevance minus SEEN_PENALTY for clips seen before; used for ordering. */
  score: number;
  emotion_similarity: { emotion: string; intensity: number; similarity: number; at?: number }[];
};

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0); // gte-small vectors are normalized

// Clip ids this participant was shown in earlier entries.
async function seenSegmentIds(participantId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("entries")
    .select("segments_shown")
    .eq("participant_id", participantId)
    .not("segments_shown", "is", null)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.warn("seen-clip lookup failed:", error.message);
    return new Set();
  }
  const ids = new Set<string>();
  for (const row of data ?? []) {
    for (const s of ((row as { segments_shown: unknown }).segments_shown as { id?: string }[] | null) ?? []) {
      if (s?.id) ids.add(s.id);
    }
  }
  return ids;
}

// Best-scoring clips, at most PER_VIDEO from any one video. The first pass takes one clip per video so different
// videos come first; the second pass fills the remaining slots.
function diverseTop<T extends { video_id: string }>(ranked: T[], n: number): T[] {
  const out: T[] = [];
  const count = new Map<string, number>();
  for (const cap of [1, PER_VIDEO]) {
    for (const r of ranked) {
      if (out.length >= n) break;
      if (out.includes(r) || (count.get(r.video_id) ?? 0) >= cap) continue;
      out.push(r);
      count.set(r.video_id, (count.get(r.video_id) ?? 0) + 1);
    }
  }
  return out;
}

// Similarity of one query to every transcript window of every verified clip, grouped by clip (best first).
async function windowMatches(vec: number[]): Promise<Map<string, WindowRow[]>> {
  const { data, error } = await supabase.rpc("match_segment_windows", { query_embedding: JSON.stringify(vec) });
  if (error) throw error;
  const bySegment = new Map<string, WindowRow[]>();
  for (const w of (data ?? []) as WindowRow[]) {
    if (!bySegment.has(w.segment_id)) bySegment.set(w.segment_id, []);
    bySegment.get(w.segment_id)!.push(w);
  }
  for (const list of bySegment.values()) list.sort((a, b) => b.similarity - a.similarity);
  return bySegment;
}

// A clip's match to a query: mostly its single best moment, plus a little of the second best, so one stray
// sentence doesn't outweigh a clip that stays on the subject.
const clipMatch = (list: WindowRow[] | undefined, fallback: number) =>
  list?.length ? 0.75 * list[0].similarity + 0.25 * (list[1] ?? list[0]).similarity : fallback;

async function rankSegments(args: {
  topicVec: number[];
  wordsVec: number[];
  emotions: EmotionSeverity[];
  thought: string;
  seen: Set<string>;
}): Promise<Ranked[]> {
  const { topicVec, wordsVec, emotions, thought, seen } = args;
  const { data, error } = await supabase
    .from("segments")
    .select(SEGMENT_COLUMNS)
    .eq("verified", true)
    .not("embedding", "is", null)
    .limit(500);
  if (error) throw error;
  const rated = emotions.filter((e) => (e.intensity ?? 0) > 0).slice(0, MAX_EMOTION_QUERIES);
  const total = rated.reduce((s, e) => s + (e.intensity ?? 0), 0);
  // One query per rated emotion, phrased the way speakers talk, so it lands on moments about that feeling.
  const emotionVecs: number[][] = [];
  for (const e of rated) emotionVecs.push(await embed(`I felt ${e.emotion}. ${thought}`));
  const [wordWindows, ...emotionWindows] = await Promise.all([wordsVec, ...emotionVecs].map(windowMatches));

  const rows = ((data ?? []) as unknown as (SegmentCandidate & { embedding: string })[]).map(({ embedding, ...row }) => {
    const v = (typeof embedding === "string" ? JSON.parse(embedding) : embedding) as number[];
    const topic = dot(topicVec, v);
    const words = wordWindows.get(row.id);
    const best = words?.[0];
    return {
      ...row,
      similarity: topic,
      words_similarity: clipMatch(words, dot(wordsVec, v)),
      best_match: best
        ? { start_seconds: best.start_seconds, end_seconds: best.end_seconds, text: best.text, similarity: best.similarity }
        : null,
      emotion_similarity: rated.map((e, i) => {
        const list = emotionWindows[i].get(row.id);
        return {
          emotion: e.emotion,
          intensity: e.intensity ?? 0,
          similarity: clipMatch(list, dot(emotionVecs[i], v)),
          at: list?.[0]?.start_seconds,
        };
      }),
    };
  });
  const rescale = (values: number[]) => {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    return (x: number) => (hi - lo > 1e-9 ? (x - lo) / (hi - lo) : 1);
  };
  const relTopic = rescale(rows.map((r) => r.similarity));
  const relWords = rescale(rows.map((r) => r.words_similarity));
  const relEmotion = rated.map((_, i) => rescale(rows.map((r) => r.emotion_similarity[i].similarity)));
  return rows
    .map((r) => {
      const emotionScore = total
        ? r.emotion_similarity.reduce((s, x, i) => s + (x.intensity / total) * relEmotion[i](x.similarity), 0)
        : 0;
      const relevance = total
        ? WORDS_WEIGHT * relWords(r.words_similarity) + EMOTION_WEIGHT * emotionScore + TOPIC_WEIGHT * relTopic(r.similarity)
        : (WORDS_WEIGHT + EMOTION_WEIGHT) * relWords(r.words_similarity) + TOPIC_WEIGHT * relTopic(r.similarity);
      const seenBefore = seen.has(r.id);
      return { ...r, relevance, seen: seenBefore, score: relevance - (seenBefore ? SEEN_PENALTY : 0) };
    })
    .sort((a, b) => b.score - a.score);
}

function locateFocusPartWindow(
  seg: SegmentCandidate,
  quote: string | undefined,
  index: number,
  total: number,
): { start_seconds: number; end_seconds: number } {
  const segStart = Math.max(0, Number(seg.start_seconds ?? 0));
  const segEnd = Math.max(segStart + 5, Number(seg.end_seconds ?? segStart + 60));
  const span = segEnd - segStart;
  const excerpt = (seg.transcript_excerpt ?? "").trim();

  // Exact timing when the clip's timestamped transcript lines are stored: start just before the line that
  // contains the quote, and run ~25 seconds.
  const lines = (seg.transcript_lines ?? []).filter((l) => Array.isArray(l) && l[0] >= segStart && l[0] < segEnd);
  if (lines.length && quote && quote.trim().length >= 8) {
    const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, " ").replace(/\s+/g, " ").trim();
    const words = norm(quote).split(" ");
    for (const n of [words.length, 4, 3]) {
      const probe = words.slice(0, Math.min(n, words.length)).join(" ");
      if (probe.length < 6) continue;
      // Search each line joined with the next, since a quote can cross a line break.
      // Prefer a line that contains the words by itself; otherwise allow the quote to cross into the next line.
      let hit = lines.findIndex((l) => norm(l[1]).includes(probe));
      if (hit < 0) hit = lines.findIndex((l, i) => norm(`${l[1]} ${lines[i + 1]?.[1] ?? ""}`).includes(probe));
      if (hit >= 0) {
        const start = Math.max(segStart, Math.floor(lines[hit][0]) - 2);
        const end = Math.min(segEnd, start + 25);
        return { start_seconds: start, end_seconds: Math.max(end, Math.min(segEnd, start + 12)) };
      }
    }
  }

  if (excerpt && quote && quote.trim().length >= 8) {
    const cleanExcerpt = excerpt.toLowerCase();
    const cleanQuote = quote.trim().toLowerCase();
    let idx = cleanExcerpt.indexOf(cleanQuote);
    if (idx < 0) {
      // Fallback: match the first 3 words of the quote
      const firstWords = cleanQuote.split(/\s+/).slice(0, 3).join(" ");
      if (firstWords.length >= 6) idx = cleanExcerpt.indexOf(firstWords);
    }
    if (idx >= 0) {
      const centerRatio = Math.min(0.95, Math.max(0.05, (idx + cleanQuote.length / 2) / cleanExcerpt.length));
      const centerSec = Math.round(segStart + centerRatio * span);
      const halfWin = Math.min(14, Math.max(8, Math.round(span / 4)));
      const start = Math.max(segStart, centerSec - halfWin);
      const end = Math.min(segEnd, Math.max(start + 12, centerSec + halfWin));
      return { start_seconds: start, end_seconds: end };
    }
  }

  // Fallback: evenly partition the verified segment across focus parts
  const count = Math.max(1, total);
  const partSpan = span / count;
  const start = Math.round(segStart + index * partSpan);
  const end = Math.min(segEnd, Math.max(start + 10, Math.round(segStart + (index + 1) * partSpan)));
  return { start_seconds: start, end_seconds: end };
}

function normalizeFocusParts(seg: SegmentCandidate, rawParts: RawFocusPart[] | undefined) {
  const cleaned = (Array.isArray(rawParts) ? rawParts : [])
    .filter((p) => p && (p.takeaway || p.title))
    .slice(0, 3);

  return cleaned.map((p, idx) => {
    const rawKind = String(p.kind ?? "").toLowerCase() as FocusKind;
    const kind: FocusKind = VALID_KINDS.has(rawKind)
      ? rawKind
      : idx === 0
        ? "reflection"
        : idx === 1
          ? "learning"
          : "improvement";
    const quote = typeof p.quote === "string" ? p.quote.trim().slice(0, 200) : undefined;
    const win = locateFocusPartWindow(seg, quote, idx, cleaned.length);
    return {
      kind,
      title: String(p.title ?? (kind === "reflection" ? "Reflection" : kind === "learning" ? "Key learning" : "Moving forward")).slice(0, 80),
      takeaway: String(p.takeaway ?? "").trim().slice(0, 500),
      target_emotion: typeof p.target_emotion === "string" && p.target_emotion.trim() ? p.target_emotion.trim().slice(0, 40) : undefined,
      quote: quote || undefined,
      start_seconds: win.start_seconds,
      end_seconds: win.end_seconds,
    };
  });
}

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

  const participant_id = typeof body?.participant_id === "string" ? body.participant_id : null;
  if (!await hasSession(req, participant_id)) return json({ error: "Enter the study access code to continue." }, 401);
  const models = selectModels(body.settings);
  if (!models) return json({ error: "Select an available provider and model in Settings." }, 400);
  const { mainModel, chatJSON } = models;

  const condition = body.condition === "text" ? "text" : "video";
  const round = body.round === 1 || body.round === 2 ? body.round : null;
  // Situation card id from web/src/scenarios.ts, or "own". Anything else is stored as null.
  const scenario = typeof body.scenario === "string" && /^[a-z_-]{1,40}$/.test(body.scenario) ? body.scenario : null;
  const situation = String(body.situation ?? "").trim().slice(0, 2000);
  const thought = String(body.thought ?? "").trim().slice(0, 1000);
  if (!situation || !thought) return json({ error: "Please describe both the situation and the thought." }, 400);

  const scale = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10 ? (v as number) : null);
  const rawEmotions = Array.isArray(body.emotions) ? body.emotions : [];
  const emotions: EmotionSeverity[] = rawEmotions
    .map((item) => ({
      emotion: String((item as Record<string, unknown>)?.emotion ?? "").trim().slice(0, 40),
      intensity: scale((item as Record<string, unknown>)?.intensity),
    }))
    .filter((e) => e.emotion.length > 0)
    .slice(0, 10)
    .sort((a, b) => (b.intensity ?? 0) - (a.intensity ?? 0));

  const emotionFormatted = emotions.length
    ? emotions.map((e) => (e.intensity ? `${e.emotion} (${e.intensity}/10)` : e.emotion)).join(", ")
    : String(body.emotion ?? "").trim().slice(0, 120) || null;
  const emotion = emotions.length
    ? emotions.map((e) => e.emotion).join(", ")
    : String(body.emotion ?? "").trim().slice(0, 120) || null;

  const belief_before = scale(body.belief_before);
  const ratedIntensities = emotions.map((e) => e.intensity).filter((v): v is number => v !== null);
  const emotion_before = ratedIntensities.length ? Math.max(...ratedIntensities) : scale(body.emotion_before);

  const base = {
    participant_id, condition, round, scenario, situation, thought, emotion, belief_before, emotion_before, model: mainModel,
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
    // 2. Embed situation, thought, and highest-severity emotions for retrieval.
    const embedInput = emotionFormatted ? `${situation}\n${thought}\nEmotions: ${emotionFormatted}` : `${situation}\n${thought}`;
    const queryVec = await embed(embedInput);
    const queryEmbedding = JSON.stringify(queryVec);

    // 3. Most similar expert reframes (Sharma et al. dataset) as references. Optional: skip on error.
    let references: (ExpertReference & { id: number })[] = [];
    const { data: refs, error: refErr } = await supabase.rpc("match_reframing_examples", {
      query_embedding: queryEmbedding,
      match_count: 3,
    });
    if (refErr) console.warn("reference retrieval failed:", refErr.message);
    else references = (refs ?? []) as typeof references;

    // 4. Analyze + reframe in one call (keeps us well inside free-tier rate limits)
    // Which model(s) actually answered (the main one, or the fallback if its daily quota ran out).
    const modelsUsed = new Set<string>();
    const onModel = (m: string) => modelsUsed.add(m);
    const a = await chatJSON<Analysis>(
      analyzeAndReframeMessages(situation, thought, emotionFormatted, references, !!scenario && scenario !== "own"),
      { onModel },
    );
    const analysis = {
      summary: String(a.summary ?? ""),
      themes: Array.isArray(a.themes) ? a.themes.map(String).slice(0, 3) : [],
      thinking_traps: Array.isArray(a.thinking_traps)
        ? a.thinking_traps.map(String).filter((t) => THINKING_TRAPS.includes(t.toLowerCase())).slice(0, 3)
        : [],
      // Tips for the rewrite step: which words in their thought show each trap, and a question to rethink them.
      trap_hints: (Array.isArray(a.trap_hints) ? a.trap_hints : [])
        .map((h) => ({
          trap: String(h?.trap ?? "").toLowerCase(),
          words: String(h?.words ?? "").trim().slice(0, 80),
          question: String(h?.question ?? "").trim().slice(0, 200),
        }))
        // Keep only hints anchored in words they actually wrote, so the tip never argues with something unsaid.
        .filter((h) => THINKING_TRAPS.includes(h.trap) && h.question && h.words)
        .filter((h) => thought.toLowerCase().includes(h.words.toLowerCase()))
        .slice(0, 2),
      ...(emotions.length ? { emotions } : {}),
    };
    // Labels for the story picture under the reframe (thought stops at the low point; the reframe continues it).
    const story = storyBeats(a.story);
    if (story) Object.assign(analysis, { story });
    const reframe = String(a.reframe ?? "").trim();
    if (!reframe) throw new Error("Empty reframe from model");

    // 5. Video condition: retrieve + explain + highlight reflection/learning/improvement focus parts
    let segments: unknown[] = [];
    let segments_shown: unknown[] = [];
    // Every verified clip in ranking order, so the page can list the ones not recommended (to check the ranking).
    let ranking: unknown[] = [];
    let retrieval: Record<string, unknown> | null = null;
    if (condition === "video") {
      // Topic: situation + thought (without the emotion list). Words: what the participant themselves wrote. For a
      // preset scenario that's the thought alone, since the scenario text is identical for every participant.
      const topicVec = emotions.length ? await embed(`${situation}\n${thought}`) : queryVec;
      const ownWords = scenario && scenario !== "own" ? thought : `${situation}\n${thought}`;
      const wordsVec = await embed(ownWords);
      const seen = participant_id ? await seenSegmentIds(participant_id) : new Set<string>();
      const ranked = await rankSegments({ topicVec, wordsVec, emotions, thought, seen });
      const candidates = diverseTop(ranked, MAX_CANDIDATES);

      if (candidates.length > 0) {
        const cands = candidates;
        const byId = new Map(cands.map((c) => [c.id, c]));
        // Models sometimes drop a character from long ids ("yt_481aTyNjJw_466"). Accept the one candidate with the
        // same start time whose id differs only slightly.
        const resolveId = (raw: string) => {
          if (byId.has(raw)) return raw;
          const tail = raw.match(/_(\d+)$/)?.[1];
          const close = cands.filter(
            (c) => tail && c.id.endsWith(`_${tail}`) && c.id.slice(0, 6) === raw.slice(0, 6) && Math.abs(c.id.length - raw.length) <= 2,
          );
          return close.length === 1 ? close[0].id : raw;
        };
        const validPicks = (p: Picks) => {
          const perVideo = new Map<string, number>();
          return (Array.isArray(p?.picks) ? p.picks : [])
            .map((x) => ({
              id: resolveId(String(x?.id ?? (x as Record<string, unknown>)?.candidate_id ?? "")),
              why: x?.why,
              focus_parts: x?.focus_parts,
            }))
            .filter((x) => byId.has(x.id) && x.why)
            .filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i)
            .filter((x) => {
              const v = byId.get(x.id)!.video_id;
              perVideo.set(v, (perVideo.get(v) ?? 0) + 1);
              return perVideo.get(v)! <= PER_VIDEO;
            })
            .slice(0, MAX_SHOWN);
        };
        const p = await chatJSON<Picks>(explainMessages(situation, thought, analysis.summary, cands, false, emotions), {
          temperature: 0.3,
          maxTokens: 1400,
          onModel,
        });
        let picks = validPicks(p);
        let fallback = false;
        if (picks.length === 0 && cands[0].similarity >= FALLBACK_SIMILARITY) {
          const p2 = await chatJSON<Picks>(
            explainMessages(situation, thought, analysis.summary, [cands[0]], true, emotions),
            { temperature: 0.3, maxTokens: 1100, onModel },
          );
          picks = validPicks(p2).slice(0, 1);
          fallback = picks.length > 0;
        }
        // Show the most relevant first: order by the severity-weighted score.
        picks.sort((x, y) => byId.get(y.id)!.score - byId.get(x.id)!.score);
        segments = picks.map((x) => {
          const seg = byId.get(x.id)!;
          const { transcript_lines: _lines, emotion_similarity: _es, relevance: _rel, seen: _seen, words_similarity: _ws, ...publicSeg } = seg;
          return {
            ...publicSeg,
            why: String(x.why ?? ""),
            focus_parts: normalizeFocusParts(seg, x.focus_parts),
          };
        });
        segments_shown = picks.map((x) => {
          const seg = byId.get(x.id)!;
          return {
            id: x.id,
            similarity: seg.similarity,
            score: seg.score,
            why: x.why,
            focus_parts: normalizeFocusParts(seg, x.focus_parts),
          };
        });
        retrieval = {
          weights: { words: WORDS_WEIGHT, emotions: EMOTION_WEIGHT, topic: TOPIC_WEIGHT, seen_penalty: SEEN_PENALTY, per_video: PER_VIDEO },
          verified_clips: ranked.length,
          candidates: cands.map((c) => ({
            id: c.id,
            similarity: c.similarity,
            relevance: c.relevance,
            words_similarity: c.words_similarity,
            best_match: c.best_match && { start: c.best_match.start_seconds, end: c.best_match.end_seconds, similarity: c.best_match.similarity },
            seen: c.seen,
            score: c.score,
            emotions: c.emotion_similarity,
          })),
          model_picked: (Array.isArray(p?.picks) ? p.picks : []).map((x) => x?.id ?? null),
          shown: picks.map((x) => x.id),
          fallback,
        };
        const shownIds = new Set(picks.map((x) => x.id));
        const candidateIds = new Set(cands.map((c) => c.id));
        ranking = ranked.map((r, i) => ({
          rank: i + 1,
          id: r.id,
          video_id: r.video_id,
          channel: r.channel,
          title: r.title,
          start_seconds: r.start_seconds,
          end_seconds: r.end_seconds,
          speaker_context: r.speaker_context,
          summary: r.summary,
          relevance: Math.round(r.relevance * 1000) / 1000,
          seen: r.seen,
          shown: shownIds.has(r.id),
          // Sent to the AI as one of the top candidates (and not picked, unless shown).
          candidate: candidateIds.has(r.id),
          best_match: r.best_match && { start_seconds: r.best_match.start_seconds, text: r.best_match.text.slice(0, 240) },
        }));
      } else {
        retrieval = { candidates: [], picked: [] };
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
        retrieval,
        model: [...modelsUsed].join(", ") || mainModel,
        latency_ms: Date.now() - t0,
      })
      .select("id")
      .single();

    return json({ entry_id: entry?.id ?? null, crisis: false, condition, analysis, reframe, segments, ranking });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(message);
    await supabase.from("entries").insert({ ...base, error: message.slice(0, 1000), latency_ms: Date.now() - t0 });
    return json({ error: "Sorry, something went wrong generating a response. Please try again." }, 502);
  }
});
