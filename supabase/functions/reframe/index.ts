// POST /functions/v1/reframe
// body: { participant_id, condition: "text" | "video", round?: 1 | 2, scenario?, situation, thought,
//         emotion?, emotions?: [{emotion, intensity}], belief_before?: 1-10, emotion_before?: 1-10 }
//         writing?: { pacing, shown, accepted: [{from, to}], severity_first, severity_final }  (logged in entries.writing)
//         support?: { mode: "listen" | "perspective" | "plan", tone: "gentle" | "balanced" | "direct" }
//         clarifications?: [{ question, answer }]   (answers to the optional quick questions; both saved in entries.support)
//   -> reframe is returned whole and as parts { acknowledge, perspective, next_step } so the page can hold the next
//      step back until the participant asks for it.
// Actions "clarify", "follow_up" and "anonymize": see ./support.ts. Voice actions "transcribe", "voice_session",
// "voice_turn" and "speak": see ./voice.ts.
// body: { action: "write_assist", participant_id, situation, text, severity?: true }
//   -> { severity: {score 0-10, permanence, self_blame, agency, intensity} | null, suggestions: [{from, to, severity}],
//        dropped?: [{from, to, severity, intensity, reason}] (only with severity: true, for the researcher view) }
//   Negative offers continuations. Other styles offer word replacements.
// Generates a reframe, and in the video condition builds a storyline: moments from up to three clips, one per story
// chapter (felt / turn / helped, see ./storyline.ts). Only when fewer than two chapters find a fitting moment does it
// fall back to 1-2 whole clips with focus_parts (the earlier clip cards).
// Participants in the search-enhancement group (participants.enhance) get clips found with an AI-written fuller
// description of what they wrote and rated; both rankings are logged in entries.retrieval for every video entry.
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
import { parseClarifications, parseSupport, workField } from "../_shared/support.ts";
import { anonymize, clarify, followUp, videoBridge } from "./support.ts";
import { speak, transcribe, voiceSession, voiceTurn } from "./voice.ts";
import { linkTones, tone, toneFeedback, toneHint } from "../_shared/tone.ts";
import { buildStoryline, type StoryClip } from "./storyline.ts";
import {
  analyzeAndReframeMessages,
  enhanceMessages,
  explainMessages,
  pickPassageMessages,
  OFFERED_STYLES,
  severityMessages,
  severityOf,
  writingSuggestMessages,
  THINKING_TRAPS,
  type Candidate,
  type EmotionSeverity,
  type ExpertReference,
} from "../_shared/prompts.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

/** Tell the discover function about a gap in the clip library (in the background; it never delays the response).
 *  Only the situation card, the concern category and fixed-list themes are sent, never the participant's words. */
function reportGap(gap: { entry_id: string | null; scenario: string | null; concern: string; themes: string[]; chapters: string[]; field: string | null }) {
  const token = Deno.env.get("ADMIN_TOKEN");
  if (!token || !gap.chapters.length) return;
  EdgeRuntime.waitUntil(
    fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/discover`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-token": token },
      body: JSON.stringify({ action: "gap", ...gap }),
    }).then((r) => r.ok || console.warn("gap report failed:", r.status)).catch((e) => console.warn("gap report failed:", e)),
  );
}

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
  summary: string; themes: string[]; thinking_traps: string[]; trap_hints?: TrapHint[]; story?: Partial<StoryBeats>;
  acknowledge?: string; perspective?: string; next_step?: string;
  /** Older single-text format, still accepted if a model returns it. */
  reframe?: string;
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
type Picks = { picks: { id: string; passage?: number; evidence?: string; why: string; differs?: string; focus_parts?: RawFocusPart[] }[] };
const VALID_KINDS = new Set<FocusKind>(["reflection", "learning", "improvement"]);

type SegmentCandidate = Candidate & {
  video_id: string;
  channel: string;
  title: string;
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
const SEEN_PENALTY = 0.3;
const MAX_CANDIDATES = 6;
const MAX_SHOWN = 2;
const CONCERNS = new Set(["finances", "self-worth", "uncertainty", "belonging", "comparison", "relationships", "performance", "lost-opportunity", "other"]);
const FIELD_BOOST = 0.15;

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
    for (const s of ((row as { segments_shown: unknown }).segments_shown as { id?: string; video_id?: string }[] | null) ?? []) {
      if (s?.id) ids.add(s.id);
      if (s?.video_id) ids.add(s.video_id);
    }
  }
  return ids;
}

// Keep one clip per source. In enhanced sessions reserve a place for each query's strongest source.
function shortlist(ranked: Ranked[], seeds: Ranked[]) {
  const sources = new Map<string, Ranked>();
  for (const r of [...seeds, ...ranked]) {
    if (!sources.has(r.video_id)) sources.set(r.video_id, r);
    if (sources.size === MAX_CANDIDATES) break;
  }
  return [...sources.values()];
}

// Quotes are sourced server-side from numbered transcript passages, even if the model misquotes a caption.
function supportingPassage(c: SegmentCandidate, pick: Picks["picks"][number]) {
  const passages = c.passages ?? [];
  const p = Number.isInteger(pick.passage) ? passages[Number(pick.passage) - 1] : undefined;
  const raw = typeof pick.evidence === "string" ? pick.evidence.trim().replace(/\s+/g, " ") : "";
  if (raw && raw.split(" ").length >= 5 && raw.length <= 240) {
    for (const w of p ? [p, ...passages] : passages) {
      const text = w.text.replace(/\s+/g, " ");
      const norm = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'");
      const offset = norm(text).indexOf(norm(raw));
      if (offset >= 0) return { quote: text.slice(offset, offset + raw.length), start_seconds: w.start_seconds };
    }
  }
  return p ? { quote: p.text, start_seconds: p.start_seconds } : null;
}

function passagesFor(c: SegmentCandidate) {
  const passages: { text: string; start_seconds: number }[] = [];
  for (const w of [c.concern_match, c.best_match]) {
    if (w && !passages.some(p => p.start_seconds === w.start_seconds)) passages.push(w);
  }
  // Include the rest of the verified clip so a relevant line outside the two best windows can support a pick.
  let words = 0;
  for (const [at, caption] of c.transcript_lines ?? []) {
    if (at < c.start_seconds || at >= c.end_seconds || !caption.trim()) continue;
    if (words === 0) passages.push({ start_seconds: at, text: "" });
    const last = passages[passages.length - 1];
    last.text = (last.text + " " + caption).trim();
    words += caption.trim().split(/\s+/).length;
    if (words >= 35) words = 0;
  }
  if (!passages.length && c.transcript_excerpt) passages.push({ start_seconds: c.start_seconds, text: c.transcript_excerpt.slice(0, 700) });
  return passages;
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
  const seenVideos = new Set(rows.filter(r => seen.has(r.id) || seen.has(r.video_id)).map(r => r.video_id));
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
      const seenBefore = seenVideos.has(r.video_id);
      return { ...r, relevance, seen: seenBefore, score: relevance - (seenBefore ? SEEN_PENALTY : 0) };
    })
    .sort((a, b) => b.score - a.score);
}

/** Every verified clip in ranking order, marked shown / sent to the AI, so the page can list the others. */
function rankingOf(ranked: Ranked[], shownIds: Set<string>, candidateIds: Set<string>) {
  return ranked.map((r, i) => ({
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

type ChatJSON = NonNullable<ReturnType<typeof selectModels>>["chatJSON"];
type Codes = { id?: string; permanence?: number; self_blame?: number; agency?: number; intensity?: number };
const code03 = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(3, Math.round(Number(v)))) : null);

/** Severity of each text (by id), from one scoring call. */
async function scoreTexts(chatJSON: ChatJSON, items: { id: string; text: string }[]) {
  const out = await chatJSON<{ codes?: Codes[] }>(severityMessages(items), { temperature: 0, maxTokens: 900 + 100 * items.length });
  const byId = new Map<string, { score: number; permanence: number; self_blame: number; agency: number; intensity: number }>();
  for (const c of Array.isArray(out?.codes) ? out.codes : []) {
    const p = code03(c?.permanence), s = code03(c?.self_blame), a = code03(c?.agency), n = code03(c?.intensity);
    if (p === null || s === null || a === null || n === null) continue;
    byId.set(String(c?.id), { score: severityOf({ permanence: p, self_blame: s, agency: a }), permanence: p, self_blame: s, agency: a, intensity: n });
  }
  return byId;
}

/** Anchor a continuation to the entire draft, so older clients can apply it as a replacement too. */
function continuations(text: string, raw: unknown) {
  const edits: { from: string; to: string; kind: "append" }[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (typeof item !== "string") continue;
    const ending = item.trim().replace(/\s+/g, " ");
    if (!ending || ending.split(" ").length > 20 || ending.length > 180) continue;
    if (ending.toLowerCase().includes(text.trim().toLowerCase()) || text.toLowerCase().includes(ending.toLowerCase())) continue;
    const space = /\s$/.test(text) || /^[,.;:!?…’']/.test(ending) ? "" : " ";
    const to = text + space + ending;
    if (to.length > 1000 || isCrisis(to) || edits.some(e => e.to === to)) continue;
    edits.push({ kind: "append", from: text, to });
    if (edits.length === 2) break;
  }
  return edits;
}

async function writeAssist(chatJSON: ChatJSON, help: string, body: Record<string, unknown>) {
  const text = String(body.text ?? "").slice(0, 1000);
  const situation = String(body.situation ?? "").trim().slice(0, 2000);
  const wantSeverity = body.severity === true;
  const style = OFFERED_STYLES.has(help) ? help : null;
  if ((!style && !wantSeverity) || text.trim().split(/\s+/).length < 3 || isCrisis(situation, text)) {
    return json({ severity: null, suggestions: [] });
  }
  try {
    let suggestions: { from: string; to: string; kind?: "append" }[] = [];
    if (style) {
      const r = await chatJSON<{ continuations?: unknown; suggestions?: { from?: string; to?: string }[] }>(
        writingSuggestMessages({ situation, text, style }),
        { temperature: 0.3, maxTokens: 1000 },
      );
      const lower = text.toLowerCase();
      suggestions = style === "negative" ? continuations(text, r?.continuations) : (Array.isArray(r?.suggestions) ? r.suggestions : [])
        .map((x) => {
          const from = String(x?.from ?? "").trim();
          const at = from ? lower.indexOf(from.toLowerCase()) : -1;
          // Use their exact spelling of the words, so the replacement lands on the right text.
          return { from: at >= 0 ? text.slice(at, at + from.length) : "", to: String(x?.to ?? "").replace(/\s+/g, " ").trim().slice(0, 120) };
        })
        .filter((x) => x.from && x.to && x.to.toLowerCase() !== x.from.toLowerCase())
        .filter((x, i, all) => all.findIndex((y) => y.from === x.from) === i)
        .slice(0, 2);
    }
    const applied = suggestions.map((s) => s.kind === "append" ? s.to : text.replace(s.from, () => s.to));
    const scores = await scoreTexts(chatJSON, [{ id: "t0", text }, ...applied.map((t, i) => ({ id: `t${i + 1}`, text: t }))]);
    const now = scores.get("t0") ?? null;
    const judged = suggestions.map((s, i) => {
      const code = scores.get(`t${i + 1}`);
      let reason: string | null = null;
      if (!now || !code) reason = "not scored";
      else if (s.kind === "append") {
        if (code.intensity === 3 || code.self_blame === 3 || code.permanence === 3) reason = "extreme wording or judgment";
      } else if (code.score > now.score) reason = "raises severity";
      else if (code.intensity > now.intensity) reason = "stronger words";
      return { ...s, severity: code?.score ?? null, intensity: code?.intensity ?? null, reason };
    });
    const kept = judged.filter((s) => !s.reason).map(({ kind, from, to, severity }) => ({ kind, from, to, severity }));
    // Researcher view: also say which suggestions the guard dropped, and why.
    const dropped = wantSeverity ? judged.filter((s) => s.reason) : undefined;
    return json({ severity: now, suggestions: kept, ...(dropped ? { dropped } : {}) });
  } catch (e) {
    console.warn("write_assist failed:", e instanceof Error ? e.message : e);
    return json({ severity: null, suggestions: [] });
  }
}

/** What happened while the thought was written, as sent by the page; the help style comes from the participant. */
function writingLog(raw: unknown, help: string) {
  const w = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sev = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10 ? (v as number) : null);
  const accepted = (Array.isArray(w.accepted) ? w.accepted : []).slice(0, 20).map((x) => ({
    ...(x?.kind === "append" ? { kind: "append" } : {}),
    from: String((x as Record<string, unknown>)?.from ?? "").slice(0, 200),
    to: String((x as Record<string, unknown>)?.to ?? "").slice(0, 200),
  }));
  const pc = (w.pacing && typeof w.pacing === "object" ? w.pacing : null) as Record<string, unknown> | null;
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? v : null);
  return {
    help,
    // When suggestions appeared (seconds, words): pause after typing, least time between rounds, per round, first after.
    pacing: pc && { delay: num(pc.delay, 0, 60), cooldown: num(pc.cooldown, 0, 600), max: num(pc.max, 1, 2), min_words: num(pc.minWords, 1, 50) },
    shown: Number.isInteger(w.shown) ? Math.min(w.shown as number, 1000) : 0,
    accepted,
    severity_first: sev(w.severity_first),
    severity_final: sev(w.severity_final),
  };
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
  const replay = body.action === "replay_video";
  const review = body.action === "retrieval_review";
  if ((replay || review) && (!Deno.env.get("ADMIN_TOKEN") || req.headers.get("x-admin-token") !== Deno.env.get("ADMIN_TOKEN"))) return json({ error: "Forbidden" }, 403);
  if (review) {
    const { data, error } = await supabase.from("retrieval_review_queue").select("*").order("scenario").order("concern").order("similarity", { ascending: false });
    return error ? json({ error: "Could not load retrieval review." }, 503) : json({ queue: data });
  }
  if (replay && (participant_id || body.condition !== "video")) return json({ error: "Replay requires a synthetic video request." }, 400);
  if (!replay && !await hasSession(req, participant_id)) return json({ error: "Enter the study access code to continue." }, 401);
  const models = selectModels(body.settings);
  if (!models) return json({ error: "Select an available provider and model in Settings." }, 400);
  const { mainModel, chatJSON } = models;
  const group = participant_id
    ? (await supabase.from("participants").select("enhance, writing_help").eq("id", participant_id).maybeSingle()).data
    : null;

  if (body.action === "write_assist") {
    return writeAssist(chatJSON, String(group?.writing_help ?? "off"), body);
  }
  if (body.action === "clarify") return clarify(chatJSON, body);
  if (body.action === "follow_up") return followUp(supabase, chatJSON, mainModel, participant_id, body);
  if (body.action === "video_bridge") return videoBridge(supabase, chatJSON, mainModel, participant_id, body);
  if (body.action === "anonymize") return anonymize(chatJSON, body);
  if (body.action === "transcribe") return transcribe(body);
  if (body.action === "voice_session") return voiceSession(supabase, participant_id, body);
  if (body.action === "voice_turn") return voiceTurn(supabase, participant_id, body);
  if (body.action === "speak") return speak(supabase, participant_id, body);
  if (body.action === "tone") return tone(supabase, participant_id, body);
  if (body.action === "tone_feedback") return toneFeedback(supabase, participant_id, body);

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

  const support = parseSupport(body.support);
  const clarifications = parseClarifications(body.clarifications);
  // Tones of the situation and thought, if they spoke them with Speak (voice_tones ids).
  const voiceTones = (Array.isArray(body.voice_tones) ? body.voice_tones : []).filter((x): x is string => typeof x === "string").slice(0, 4);
  // The work field (tech, finance...) for an internship or job situation, from the quick question or their own words:
  // clips from that field rank higher.
  const field = workField(clarifications, scenario, `${situation} ${thought}`);
  const base = {
    participant_id, condition, round, scenario, situation, thought, emotion, belief_before, emotion_before, model: mainModel,
    writing: writingLog(body.writing, String(group?.writing_help ?? "off")),
    support: { ...support, clarifications, voice_tones: voiceTones },
  };

  // 1. Safety screen
  if (isCrisis(situation, thought)) {
    if (replay) return json({ crisis: true, segments: [] });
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
    // Video round: the fuller search description, written alongside the reframe (both groups, so both rankings can
    // be logged; only the enhancement group's clips are found with it).
    const enhancing = condition === "video"
      ? chatJSON<{ text?: string; concern?: string; terms?: unknown }>(
        enhanceMessages({ situation, thought, emotions, belief: belief_before, imagined: !!scenario && scenario !== "own" }),
        { temperature: 0.2, maxTokens: 500 },
      ).catch((e) => {
        console.warn("search enhancement failed:", e instanceof Error ? e.message : e);
        return null;
      })
      : null;
    const a = await chatJSON<Analysis>(
      analyzeAndReframeMessages(situation + await toneHint(supabase, participant_id, voiceTones).catch(() => ""), thought,
        emotionFormatted, references, !!scenario && scenario !== "own", support, clarifications),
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
    const sentence = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 900);
    const parts = { acknowledge: sentence(a.acknowledge), perspective: sentence(a.perspective), next_step: sentence(a.next_step) };
    const hasParts = !!(parts.acknowledge && parts.perspective);
    // The whole reply is still stored as one text: the rewrite step and the follow-ups read entries.reframe.
    const reframe = hasParts ? [parts.acknowledge, parts.perspective, parts.next_step].filter(Boolean).join(" ") : sentence(a.reframe);
    if (!reframe) throw new Error("Empty reframe from model");
    if (hasParts) Object.assign(analysis, { parts });

    // 5. Video condition: retrieve + explain + highlight reflection/learning/improvement focus parts
    let segments: unknown[] = [];
    let storyline: Awaited<ReturnType<typeof buildStoryline>>["moments"] = [];
    let missingChapters: string[] = [];
    let gapConcern = "other";
    let segments_shown: unknown[] = [];
    // Every verified clip in ranking order, so the page can list the ones not recommended (to check the ranking).
    let ranking: unknown[] = [];
    let retrieval: Record<string, unknown> | null = null;
    let discoveryVector: number[] | null = null;
    let enhanceLog: Record<string, unknown> | null = null;
    if (condition === "video") {
      // Topic: situation + thought (without the emotion list). Words: what the participant themselves wrote. For a
      // preset scenario that's the thought alone, since the scenario text is identical for every participant.
      const topicVec = emotions.length ? await embed(`${situation}\n${thought}`) : queryVec;
      const ownWords = (scenario && scenario !== "own" ? thought : `${situation}\n${thought}`) +
        (field ? `\nMy ${field.noun} was in ${field.label}.` : "");
      const wordsVec = await embed(ownWords);
      const seen = participant_id ? await seenSegmentIds(participant_id) : new Set<string>();
      const rankedOriginal = await rankSegments({ topicVec, wordsVec, emotions, thought, seen });
      if (field) {
        // A clip from the same field moves up; others stay, since a good story from another field still helps.
        for (const r of rankedOriginal) {
          const text = [r.speaker_context, r.challenge, r.summary, r.transcript_excerpt].join(" ");
          if (field.re.test(text)) {
            r.relevance += FIELD_BOOST;
            r.score += FIELD_BOOST;
            (r as Record<string, unknown>).field_match = true;
          }
        }
        rankedOriginal.sort((a, b) => b.score - a.score);
      }
      const expansion = await enhancing;
      const concern = CONCERNS.has(expansion?.concern ?? "") ? expansion!.concern : "other";
      const enhancedText = String(expansion?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
      const focusedVec = enhancedText ? await embed(enhancedText) : null;
      discoveryVector = focusedVec ?? wordsVec;
      const focusWindows = focusedVec ? await windowMatches(focusedVec) : new Map<string, WindowRow[]>();
      const terms = Array.isArray(expansion?.terms) ? [...new Set(expansion!.terms.filter(
        (x): x is string => typeof x === "string" && x.trim().length >= 3 && x.length <= 48,
      ).map(x => x.toLowerCase().trim()))].slice(0, 8) : [];
      // Add lexical evidence to the dense window score; a generic layoff passage rarely mentions rent or bills.
      for (const windows of focusWindows.values()) {
        for (const w of windows) {
          const words = " " + w.text.toLowerCase().replace(/[^a-z0-9']+/g, " ") + " ";
          const hits = terms.filter(term => words.includes(" " + term + " ")).length;
          w.similarity += 0.04 * Math.min(3, hits);
        }
        windows.sort((a, b) => b.similarity - a.similarity);
      }
      const focusScores = rankedOriginal.map(r => clipMatch(focusWindows.get(r.id), 0));
      const low = Math.min(...focusScores), high = Math.max(...focusScores);
      const combined = rankedOriginal.map((r, i) => {
        const focus = high > low ? (focusScores[i] - low) / (high - low) : r.relevance;
        const relevance = 0.55 * r.relevance + 0.45 * focus;
        return { ...r, concern_match: focusWindows.get(r.id)?.[0], relevance, score: relevance - (r.seen ? SEEN_PENALTY : 0),
          focusScore: focus - (r.seen ? SEEN_PENALTY : 0) };
      }).sort((a, b) => b.score - a.score);
      const useEnhanced = (replay ? body.enhance !== false : !!group?.enhance) && focusWindows.size > 0;
      const ranked = useEnhanced ? combined : rankedOriginal;
      const other = useEnhanced ? rankedOriginal : focusedVec ? combined : null;
      enhanceLog = {
        group: (replay ? body.enhance !== false : group?.enhance) ? "enhanced" : "original",
        used: useEnhanced,
        text: enhancedText || null,
        // The other ranking's top 10, to compare with what this participant was shown.
        other_top: other ? other.slice(0, 10).map((r) => ({ id: r.id, relevance: Math.round(r.relevance * 1000) / 1000 })) : null,
      };
      const seeds = useEnhanced ? [
        combined.find(r => r.id === rankedOriginal[0]?.id)!,
        [...combined].sort((a, b) => b.focusScore - a.focusScore)[0],
      ].filter(Boolean) : [];
      const candidates = shortlist(ranked, seeds).map(c => ({ ...c, passages: passagesFor(c) }));

      // The storyline, built from the reframe's perspective and next step (so only when the reply came in parts).
      let storylineLog: Record<string, unknown> | null = null;
      if (hasParts) {
        try {
          const feltWindows = [await windowMatches(wordsVec)];
          if (useEnhanced) feltWindows.push(focusWindows);
          const built = await buildStoryline({
            chatJSON, onModel, windowMatches, clips: ranked as unknown as StoryClip[], feltWindows,
            situation: field ? `${situation}\n(Their ${field.noun} was in ${field.label}; a story from that field fits best.)` : situation,
            thought, perspective: parts.perspective, nextStep: parts.next_step,
          });
          storylineLog = { ...built.log, used: built.moments.length >= 2 };
          if (built.moments.length >= 2) storyline = built.moments;
        } catch (e) {
          console.warn("storyline failed:", e instanceof Error ? e.message : e);
          storylineLog = { error: String(e instanceof Error ? e.message : e).slice(0, 300), used: false };
        }
      }

      if (storyline.length) {
        segments_shown = storyline.map((m) => ({
          id: m.segment_id, video_id: m.video_id, chapter: m.chapter, start_seconds: m.start_seconds,
          end_seconds: m.end_seconds, label: m.label, why: m.why, differs: m.differs,
        }));
        const shownIds = new Set(storyline.map((m) => m.segment_id));
        retrieval = {
          weights: { original: useEnhanced ? 0.55 : 1, concern: useEnhanced ? 0.45 : 0, words: WORDS_WEIGHT, emotions: EMOTION_WEIGHT, topic: TOPIC_WEIGHT, seen_penalty: SEEN_PENALTY },
          verified_clips: ranked.length,
          shown: [...shownIds],
          fallback: false,
        };
        ranking = rankingOf(ranked, shownIds, new Set());
      } else if (candidates.length > 0) {
        const cands = candidates;
        const byId = new Map(cands.map((c) => [c.id, c]));
        // Short handles avoid model transcription errors in YouTube IDs. Present in stable, non-score order.
        const presented = [...cands].sort((a, b) => a.id.localeCompare(b.id));
        const p = await chatJSON<Picks>(pickPassageMessages(situation, thought, presented), { temperature: 0, maxTokens: 800, onModel });
        const proposed = Array.isArray(p?.picks) ? p.picks : [];
        const picks = proposed.flatMap(x => {
          const handle = /^v([1-9]\d*)$/.exec(String(x?.id));
          const c = handle && presented[Number(handle[1]) - 1];
          if (!c || typeof x.why !== "string" || !x.why.trim()) return [];
          const evidence = supportingPassage(c, x);
          const differs = typeof x.differs === "string" ? x.differs.replace(/\s+/g, " ").trim().slice(0, 300) : "";
          return evidence ? [{ id: c.id, evidence, why: x.why, differs, focus_parts: [] as RawFocusPart[] }] : [];
        }).filter((x, i, all) => all.findIndex(y => y.id === x.id) === i).slice(0, MAX_SHOWN);

        if (picks.length) {
          const chosen = picks.map(x => ({ ...byId.get(x.id)!, evidence: x.evidence.quote }));
          const details = await chatJSON<Picks>(explainMessages(situation, thought, analysis.summary, chosen, emotions),
            { temperature: 0, maxTokens: 1400, onModel }).catch(() => {
              console.warn("Video focus parts unavailable");
              return { picks: [] };
            });
          for (const pick of picks) {
            const detail = Array.isArray(details?.picks) && details.picks.find(x => x?.id === pick.id);
            if (detail && Array.isArray(detail.focus_parts)) pick.focus_parts = detail.focus_parts;
          }
        }
        segments = picks.map((x) => {
          const seg = byId.get(x.id)!;
          const { passages: _passages, transcript_lines: _lines, emotion_similarity: _es, relevance: _rel, seen: _seen, words_similarity: _ws, ...publicSeg } = seg;
          return {
            ...publicSeg,
            evidence: x.evidence,
            why: String(x.why ?? ""),
            differs: x.differs,
            focus_parts: normalizeFocusParts(seg, x.focus_parts),
          };
        });
        segments_shown = picks.map((x) => {
          const seg = byId.get(x.id)!;
          return {
            id: x.id,
            video_id: seg.video_id,
            evidence: x.evidence,
            similarity: seg.similarity,
            score: seg.score,
            why: x.why,
            differs: x.differs,
            focus_parts: normalizeFocusParts(seg, x.focus_parts),
          };
        });
        retrieval = {
          weights: { original: useEnhanced ? 0.55 : 1, concern: useEnhanced ? 0.45 : 0, words: WORDS_WEIGHT, emotions: EMOTION_WEIGHT, topic: TOPIC_WEIGHT, seen_penalty: SEEN_PENALTY, per_video: 1 },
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
          model_picked: proposed.map(x => ({ handle: x?.id, passage: x?.passage })),
          presented: presented.map(c => c.id),
          shown: picks.map((x) => x.id),
          fallback: false,
        };
        ranking = rankingOf(ranked, new Set(picks.map((x) => x.id)), new Set(cands.map((c) => c.id)));
      } else {
        retrieval = { candidates: [], shown: [] };
      }
      retrieval.concern = concern;
      retrieval.version = "concern-v1";
      if (storylineLog) retrieval.storyline = storylineLog;
      if (field) {
        retrieval.field = {
          label: field.label, fixed: field.fixed, boost: FIELD_BOOST,
          matching_clips: ranked.filter((r) => (r as Record<string, unknown>).field_match).map((r) => r.id).slice(0, 20),
        };
      }
      // Chapters with no fitting moment (all of them when the page falls back to clip cards or shows nothing).
      missingChapters = ["felt", "turn", "helped"].filter((c) => !storyline.some((m) => m.chapter === c));
      gapConcern = concern ?? "other";
    }

    if (replay) return json({ segments, storyline, retrieval });
    const { data: entry, error: saveError } = await supabase
      .from("entries")
      .insert({
        ...base,
        analysis,
        reframe,
        examples_used: references.map((r) => r.id),
        segments_shown,
        video_search_embedding: discoveryVector && JSON.stringify(discoveryVector),
        retrieval: retrieval && enhanceLog ? { ...retrieval, enhance: enhanceLog } : retrieval,
        model: [...modelsUsed].join(", ") || mainModel,
        latency_ms: Date.now() - t0,
      })
      .select("id")
      .single();

    if (saveError) throw saveError;
    if (entry?.id) EdgeRuntime.waitUntil(linkTones(supabase, participant_id, voiceTones, entry.id));
    if (condition === "video" && participant_id && missingChapters.length) {
      reportGap({ entry_id: entry?.id ?? null, scenario: scenario && scenario !== "own" ? scenario : null, concern: gapConcern,
        themes: analysis.themes, chapters: missingChapters, field: field?.fixed ? field.label : null });
    }
    return json({ entry_id: entry?.id ?? null, crisis: false, condition, analysis, reframe, segments, storyline, ranking });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(message);
    if (!replay) await supabase.from("entries").insert({ ...base, error: message.slice(0, 1000), latency_ms: Date.now() - t0 });
    return json({ error: "Sorry, something went wrong generating a response. Please try again." }, 502);
  }
});
