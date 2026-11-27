export type Condition = "text" | "video";

export type Participant = { id: string; name: string; condition: Condition };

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

export type Ratings = { relevance?: number; helpfulness?: number; trust?: number; ease?: number; comment?: string };
