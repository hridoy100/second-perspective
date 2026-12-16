export type Condition = "text" | "video";

export type Order = "text-first" | "video-first";

/** round 1 = Version A, round 2 = Version B. The condition for each round comes from `order`. */
/** `used`: scenario ids already used in this session, so round 2 gets a different situation. */
export type Participant = {
  id: string;
  name: string;
  order: Order;
  round: 1 | 2;
  used?: string[];
  startedAt?: string;
  /** Between-subjects groups assigned at sign-in: clips searched with an AI-enhanced description, and the
   *  writing suggestions shown while writing the thought. */
  enhance?: boolean;
  writingHelp?: WritingHelp;
  /** The participant's last choice of how the tool should respond; pre-fills the next thought. */
  support?: Support;
};

/** How the participant wants the tool to respond (DR2). "listen" holds the next step back until they ask (DR1). */
export type SupportMode = "listen" | "perspective" | "plan";
export type SupportTone = "gentle" | "balanced" | "direct";
export type Support = { mode: SupportMode; tone: SupportTone };
export const DEFAULT_SUPPORT: Support = { mode: "perspective", tone: "balanced" };
export const MODE_INFO: Record<SupportMode, { label: string; desc: string }> = {
  listen: { label: "Feel heard first", desc: "Acknowledge how it feels. Hold back advice until I ask." },
  perspective: { label: "Another perspective", desc: "Help me see the situation another way." },
  plan: { label: "A next step", desc: "Keep it short and help me decide what to do." },
};
export const TONE_INFO: Record<SupportTone, { label: string; desc: string }> = {
  gentle: { label: "Gentle", desc: "Soft, tentative wording" },
  balanced: { label: "Balanced", desc: "Warm and plain" },
  direct: { label: "Direct", desc: "Straightforward, no cushioning" },
};

/** A short question with selectable answers, asked before the response when context is missing (DR2). */
export type ClarifyQuestion = { question: string; options: string[] };
export type Clarification = { question: string; answer: string };

/** The response in three parts; the page shows the next step separately. */
export type ReframeParts = { acknowledge: string; perspective: string; next_step: string };

export type FollowUpKind = "message" | "restyle" | "not_fit" | "next_step";
/** `voice`: spoken in the "Talk it through" conversation rather than typed. */
export type FollowUpTurn = {
  role: "user" | "assistant";
  content: string;
  kind?: FollowUpKind;
  crisis?: boolean;
  voice?: boolean;
  /** A spoken turn's id on the page, to attach its tone once labelled. */
  key?: string;
  /** How the voice came across (voice_tones), for a spoken turn in the voice chat. */
  tone?: { id: string | null; label: string | null; confidence: string | null; note: string | null };
  /** The video explanation: why the storyline below was suggested (`content` holds it as plain text for the chat). */
  bridge?: { data: VideoBridge; moments: StoryMoment[] };
};

/** Why the storyline below was suggested, how each moment relates to the participant, and what they could take from it. */
export type VideoBridge = {
  intro: string;
  moments: { n: number; relates: string; learn: string }[];
  takeaway: string;
};

/** A short-lived key for one live voice conversation (OpenAI Realtime), and its row in voice_sessions. */
export type VoiceSession = { voice_id: string; token: string; expires_at: number; model: string };

export type WritingHelp = "off" | "clearer" | "gentler" | "negative";
/** Styles that show suggestions (everything but "off"). */
export const OFFERED_STYLES: readonly WritingHelp[] = ["clearer", "gentler", "negative"];
export type EnhanceChoice = "auto" | "on" | "off";

/** Severity of a draft thought: 0-10 from permanence + self-blame + (3 - agency); intensity = strength of the words. */
export type Severity = { score: number; permanence: number; self_blame: number; agency: number; intensity: number };
export type WritingSuggestion = { kind?: "append"; from: string; to: string; severity: number };
/** Researcher view only: suggestions the server's guard dropped. */
export type DroppedSuggestion = { kind?: "append"; from: string; to: string; severity: number | null; intensity: number | null; reason: string };
/** When writing suggestions appear (researcher setting, Settings panel). Seconds and word counts. */
export type SuggestPacing = { delay: number; cooldown: number; max: 1 | 2; minWords: number };
export const DEFAULT_PACING: SuggestPacing = { delay: 2.5, cooldown: 20, max: 2, minWords: 5 };
/** Sent with the reframe request and saved in entries.writing. */
export type WritingLog = {
  pacing?: SuggestPacing;
  shown: number;
  accepted: { kind?: "append"; from: string; to: string }[];
  severity_first: number | null;
  severity_final: number | null;
};

export const conditionFor = (p: Participant): Condition =>
  (p.order === "text-first") === (p.round === 1) ? "text" : "video";

export const versionLabel = (round: 1 | 2) => (round === 1 ? "Version A" : "Version B");

export type EmotionRating = {
  emotion: string;
  intensity?: number; // 1-10
};

export type FocusPartKind = "reflection" | "learning" | "improvement";

export type FocusPart = {
  kind: FocusPartKind;
  title: string;
  takeaway: string;
  target_emotion?: string;
  quote?: string;
  start_seconds: number;
  end_seconds: number;
};

export type Segment = {
  id: string;
  video_id: string;
  channel: string;
  title: string;
  start_seconds: number;
  end_seconds: number;
  speaker_context: string | null;
  challenge: string;
  how_they_coped: string | null;
  summary: string;
  themes: string[];
  content_warnings: string[];
  why: string;
  /** Where the speaker's circumstances differ from the participant's (DR3). */
  differs?: string;
  evidence?: { quote: string; start_seconds: number };
  focus_parts?: FocusPart[];
  /** Story arc (scripts/arcs.py): stages in time order and a tone value per transcript line. */
  arc?: StoryArc | null;
};

export type ArcStage = "setback" | "low_point" | "turning_point" | "coping" | "now" | "advice";
export type StoryArc = { stages: { stage: ArcStage; start: number }[]; tone: [number, number][] };

/** The storyline (video condition): moments from different clips, one per chapter, played on one timeline. */
export type StoryChapter = "felt" | "turn" | "helped";
export const CHAPTER_INFO: Record<StoryChapter, { label: string; color: string }> = {
  felt: { label: "Someone who felt the same", color: "#D85A30" },
  turn: { label: "What changed their view", color: "#7F77DD" },
  helped: { label: "What helped", color: "#1D9E75" },
};
export type StoryMoment = {
  chapter: StoryChapter;
  segment_id: string;
  video_id: string;
  channel: string;
  title: string;
  speaker_context: string | null;
  challenge: string;
  how_they_coped: string | null;
  content_warnings: string[];
  /** The moment, in absolute video seconds. */
  start_seconds: number;
  end_seconds: number;
  /** The whole verified clip the moment comes from. */
  clip_start: number;
  clip_end: number;
  stage: ArcStage | null;
  arc: StoryArc | null;
  /** 3-6 words naming what happens. */
  label: string;
  why: string;
  differs: string;
  /** Other fitting moments for this chapter from other videos, for "Show another video". */
  alternates?: StoryMoment[];
};

export type ReframeResult = {
  entry_id: string | null;
  crisis: boolean;
  condition?: Condition;
  analysis?: {
    summary: string; themes: string[]; thinking_traps: string[]; trap_hints?: TrapHint[]; story?: StoryBeats; parts?: ReframeParts;
  };
  reframe?: string;
  segments?: Segment[];
  /** Moments from several clips in story order; when present it replaces the clip cards (segments is then empty). */
  storyline?: StoryMoment[];
  /** Every verified clip in the order retrieval ranked them (video condition). */
  ranking?: RankedClip[];
};

export type RankedClip = {
  rank: number;
  id: string;
  video_id: string;
  channel: string;
  title: string;
  start_seconds: number;
  end_seconds: number;
  speaker_context: string | null;
  summary: string;
  /** 0-1 relevance to what the participant wrote. */
  relevance: number;
  seen: boolean;
  shown: boolean;
  /** One of the top candidates sent to the AI. */
  candidate: boolean;
  best_match: { start_seconds: number; text: string } | null;
};

export type Ratings = {
  relevance?: number;
  helpfulness?: number;
  trust?: number;
  ease?: number;
  belief_after?: number; // 1-10, compare with belief_before
  belief_rewrite?: number; // 1-10, belief in the participant's own rewritten thought
  emotion_after?: number; // 1-10, overall/peak compare with emotion_before
  emotions_after?: EmotionRating[]; // per-emotion severity after
  comment?: string;
};

/** What the participant reported before seeing a response. */
export type Before = {
  emotion: string;
  emotions?: EmotionRating[];
  belief_before?: number;
  emotion_before?: number;
};

export type RewriteResult = {
  crisis: boolean;
  feedback?: string;
  assessment?: "balanced" | "partly" | "not_yet";
  still_traps?: string[];
};

/** A thinking trap the AI spotted: the exact words in the thought that show it, and a question to rethink them. */
export type TrapHint = { trap: string; words: string; question: string };

/** Short labels for the story picture under the reframe: the thought falls from the setback to its low point and
 *  stops; the reframe carries it through a turning point to a next step ("" when the reframe gives none). */
export type StoryBeats = { setback: string; low_point: string; turning_point: string; next_step: string };
