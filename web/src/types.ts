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
  focus_parts?: FocusPart[];
};

export type ReframeResult = {
  entry_id: string | null;
  crisis: boolean;
  condition?: Condition;
  analysis?: { summary: string; themes: string[]; thinking_traps: string[]; trap_hints?: TrapHint[] };
  reframe?: string;
  segments?: Segment[];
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
