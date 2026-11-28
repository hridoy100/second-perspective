export type Condition = "text" | "video";

export type Order = "text-first" | "video-first";

/** round 1 = Version A, round 2 = Version B. The condition for each round comes from `order`. */
export type Participant = { id: string; name: string; order: Order; round: 1 | 2 };

export const conditionFor = (p: Participant): Condition =>
  (p.order === "text-first") === (p.round === 1) ? "text" : "video";

export const versionLabel = (round: 1 | 2) => (round === 1 ? "Version A" : "Version B");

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
};

export type ReframeResult = {
  entry_id: string | null;
  crisis: boolean;
  condition?: Condition;
  analysis?: { summary: string; themes: string[]; thinking_traps: string[] };
  reframe?: string;
  segments?: Segment[];
};

export type Ratings = {
  relevance?: number;
  helpfulness?: number;
  trust?: number;
  ease?: number;
  belief_after?: number; // 1-10, compare with belief_before
  emotion_after?: number; // 1-10, compare with emotion_before
  comment?: string;
};

/** What the participant reported before seeing a response. */
export type Before = { emotion: string; belief_before?: number; emotion_before?: number };
