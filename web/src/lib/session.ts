import { clearAccess } from "./studyAccess";
import { DEFAULT_PACING, OFFERED_STYLES, type Before, type Clarification, type Condition, type Support, type EnhanceChoice, type Participant, type Ratings, type ReframeResult, type SuggestPacing, type WritingHelp } from "../types";

// sessionStorage: survives a page refresh during a session, cleared when the tab closes.
const P_KEY = "bt.participant";
const R_KEY = "bt.lastResult";
const LOG_KEY = "bt.sessionLog";
const RESEARCHER_KEY = "bt.researcher";
const NOTES_KEY = "bt.researcherNotes";

function read<T>(k: string): T | null {
  try {
    const v = sessionStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(k: string, v: unknown) {
  try {
    if (v === null) sessionStorage.removeItem(k);
    else sessionStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage blocked: app still works within the page */
  }
}

export const getParticipant = () => read<Participant>(P_KEY);
export const setParticipant = (p: Participant | null) => write(P_KEY, p);
export const advanceRound = () => {
  const p = getParticipant();
  if (p) setParticipant({ ...p, round: 2 });
};

export const markScenarioUsed = (scenario: string) => {
  const p = getParticipant();
  if (p && !(p.used ?? []).includes(scenario)) setParticipant({ ...p, used: [...(p.used ?? []), scenario] });
};

/** `scenario`: an id from scenarios.ts, or "own" when the participant described their own situation. */
export type StoredResult = {
  scenario: string;
  situation: string;
  thought: string;
  round: 1 | 2;
  before: Before;
  result: ReframeResult;
};
export const getLastResult = () => read<StoredResult>(R_KEY);
export const setLastResult = (r: StoredResult | null) => write(R_KEY, r);

// --- Local research session log (in-tab only; powers researcher summary & markdown export) ---

export type SessionEvent = {
  ts: string;
  type: string;
  entry_id: string | null;
  payload?: Record<string, unknown>;
};

export type SessionRoundRecord = {
  round: 1 | 2;
  condition: Condition;
  scenario: string;
  situation: string;
  thought: string;
  before: Before;
  reframe?: string;
  suggestedTraps?: string[];
  segmentsShown?: { id: string; title: string; why: string }[];
  support?: Support;
  clarifications?: Clarification[];
  rewrite?: string;
  trapsSelected?: string[];
  ratings?: Ratings;
  createdAt: string;
};

export type SessionLog = {
  rounds: SessionRoundRecord[];
  events: SessionEvent[];
  comparison?: Record<string, unknown>;
  video_diary?: Record<string, unknown>;
  /** SUS and short feedback after each version, keyed by condition. */
  usability?: Partial<Record<Condition, Record<string, unknown>>>;
};

const emptyLog = (): SessionLog => ({ rounds: [], events: [] });

export const getSessionLog = (): SessionLog => read<SessionLog>(LOG_KEY) ?? emptyLog();

export const clearSessionLog = () => write(LOG_KEY, null);

export function recordRoundEntry(entry: SessionRoundRecord) {
  const log = getSessionLog();
  log.rounds.push(entry);
  write(LOG_KEY, log);
}

export function updateLastRoundRewrite(rewrite: string, trapsSelected: string[]) {
  const log = getSessionLog();
  const last = log.rounds[log.rounds.length - 1];
  if (last) {
    last.rewrite = rewrite;
    last.trapsSelected = trapsSelected;
    write(LOG_KEY, log);
  }
}

/** Remembers how the participant wants the tool to respond, so the next thought starts from the same choice. */
export function setSupportPreference(support: Support) {
  const p = getParticipant();
  if (p) setParticipant({ ...p, support });
}

export function updateLastRoundRatings(ratings: Ratings) {
  const log = getSessionLog();
  const last = log.rounds[log.rounds.length - 1];
  if (last) {
    last.ratings = ratings;
    write(LOG_KEY, log);
  }
}

export function recordStudySection(section: "comparison" | "video_diary", answers: Record<string, unknown>) {
  const log = getSessionLog();
  log[section] = answers;
  write(LOG_KEY, log);
}

export function recordUsability(condition: Condition, answers: Record<string, unknown>) {
  const log = getSessionLog();
  log.usability = { ...log.usability, [condition]: answers };
  write(LOG_KEY, log);
}

export function recordLocalEvent(type: string, entry_id: string | null, payload?: object) {
  const log = getSessionLog();
  log.events.push({
    ts: new Date().toISOString(),
    type,
    entry_id,
    payload: payload as Record<string, unknown> | undefined,
  });
  if (log.events.length > 200) log.events = log.events.slice(-200);
  write(LOG_KEY, log);
}

export const getResearcherMode = (): boolean => read<boolean>(RESEARCHER_KEY) ?? false;
export const setResearcherMode = (v: boolean) => write(RESEARCHER_KEY, v);

export const getResearcherNotes = (): string => read<string>(NOTES_KEY) ?? "";
export const setResearcherNotes = (notes: string) => write(NOTES_KEY, notes);

/** Clears all per-session state in this tab so a fresh participant session can begin. */
export function resetSession() {
  clearAccess();
  setParticipant(null);
  setLastResult(null);
  clearSessionLog();
  setResearcherNotes("");
}

export function formatSessionMarkdown(p: Participant | null): string {
  const log = getSessionLog();
  const notes = getResearcherNotes();
  const lines: string[] = [
    `# Interview Session Notes — ${p?.name ?? "Unknown Participant"}`,
    `- **Participant ID:** \`${p?.id ?? "n/a"}\``,
    `- **Condition Order:** \`${p?.order ?? "n/a"}\``,
    `- **Search enhancement:** \`${p?.enhance ? "enhanced" : "original"}\` · **Writing suggestions:** \`${p?.writingHelp ?? "off"}\``,
    `- **Started:** ${p?.startedAt ?? "n/a"}`,
    `- **Exported:** ${new Date().toISOString()}`,
    "",
  ];
  if (notes.trim()) {
    lines.push("## Live Researcher Notes", notes.trim(), "");
  }
  log.rounds.forEach((r, idx) => {
    const emotionSummary = r.before.emotions?.length
      ? r.before.emotions.map((e) => `${e.emotion} (${e.intensity ?? "—"}/10)`).join(", ")
      : `${r.before.emotion || "—"} (${r.before.emotion_before ?? "—"}/10)`;
    lines.push(
      `## Round ${r.round} (Attempt ${idx + 1}) — Condition: ${r.condition}`,
      `- **Scenario:** ${r.scenario}`,
      `- **Situation:** ${r.situation}`,
      `- **Thought:** "${r.thought}"`,
      `- **Baseline:** belief=${r.before.belief_before ?? "—"}/10, emotions=${emotionSummary}`,
      `- **Reframe:** ${r.reframe ?? "—"}`,
    );
    if (r.support) lines.push(`- **Response style:** ${r.support.mode} · ${r.support.tone}`);
    if (r.clarifications?.length) {
      lines.push(`- **Quick questions:** ${r.clarifications.map((c) => `${c.question} → ${c.answer}`).join("; ")}`);
    }
    if (r.segmentsShown?.length) {
      lines.push(`- **Clips Shown:** ${r.segmentsShown.map((s) => `${s.title} (${s.id})`).join("; ")}`);
    }
    if (r.trapsSelected?.length) lines.push(`- **Traps Selected:** ${r.trapsSelected.join(", ")}`);
    if (r.rewrite) lines.push(`- **Participant Rewrite:** "${r.rewrite}"`);
    if (r.ratings) {
      lines.push(
        `- **Ratings:** belief_after=${r.ratings.belief_after ?? "—"}/10, belief_rewrite=${r.ratings.belief_rewrite ?? "—"}/10, emotion_after=${r.ratings.emotion_after ?? "—"}/10, relevance=${r.ratings.relevance ?? "—"}/7, helpfulness=${r.ratings.helpfulness ?? "—"}/7, trust=${r.ratings.trust ?? "—"}/7, ease=${r.ratings.ease ?? "—"}/7`,
      );
      if (r.ratings.comment) lines.push(`- **Comment:** ${r.ratings.comment}`);
    }
    lines.push("");
  });
  for (const [cond, ans] of Object.entries(log.usability ?? {})) {
    lines.push(`## Usability (${cond} version)`, "```json", JSON.stringify(ans, null, 2), "```", "");
  }
  if (log.comparison) {
    lines.push("## Comparison Answers", "```json", JSON.stringify(log.comparison, null, 2), "```", "");
  }
  if (log.video_diary) {
    lines.push("## Video-Diary Concept Answers", "```json", JSON.stringify(log.video_diary, null, 2), "```", "");
  }
  lines.push(`## Interaction Events (${log.events.length})`);
  log.events.forEach((ev) => {
    lines.push(`- \`${ev.ts}\` **${ev.type}** ${ev.payload ? JSON.stringify(ev.payload) : ""}`);
  });
  return lines.join("\n");
}

// Researcher testing: show the severity score under the thought box while writing (this browser tab only).
const SEVERITY_VIEW = "bt.showSeverity";
export function showSeverity(): boolean {
  try {
    return sessionStorage.getItem(SEVERITY_VIEW) === "1";
  } catch {
    return false;
  }
}
export function setShowSeverity(on: boolean) {
  try {
    if (on) sessionStorage.setItem(SEVERITY_VIEW, "1");
    else sessionStorage.removeItem(SEVERITY_VIEW);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(SETTINGS_EVENT));
}

/** Fired when a study setting changes, so open pages can follow (e.g. the severity view on the writing page). */
export const SETTINGS_EVENT = "bt:settings";

// Group choices for the next sign-in (Settings, or ?enhance= / ?help= on a study link). This browser tab only.
const GROUPS = "bt.groups";
export type GroupChoices = { enhance: EnhanceChoice; help: WritingHelp };
export function getGroupChoices(): GroupChoices {
  try {
    const v = JSON.parse(sessionStorage.getItem(GROUPS) ?? "null");
    return {
      enhance: v?.enhance === "on" || v?.enhance === "off" ? v.enhance : "auto",
      help: OFFERED_STYLES.includes(v?.help) ? v.help : "off",
    };
  } catch {
    return { enhance: "auto", help: "off" };
  }
}
export function setGroupChoices(next: GroupChoices) {
  try {
    sessionStorage.setItem(GROUPS, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(SETTINGS_EVENT));
}

// Writing-suggestion pacing (researcher setting, this browser tab). Takes effect at once on an open writing page.
const PACING = "bt.suggestPacing";
export function getPacing(): SuggestPacing {
  try {
    const v = JSON.parse(sessionStorage.getItem(PACING) ?? "null");
    const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && x >= lo && x <= hi ? x : d);
    return {
      delay: num(v?.delay, 0.5, 30, DEFAULT_PACING.delay),
      cooldown: num(v?.cooldown, 0, 600, DEFAULT_PACING.cooldown),
      max: v?.max === 1 ? 1 : 2,
      minWords: num(v?.minWords, 1, 50, DEFAULT_PACING.minWords),
    };
  } catch {
    return DEFAULT_PACING;
  }
}
export function setPacing(next: SuggestPacing) {
  try {
    sessionStorage.setItem(PACING, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(SETTINGS_EVENT));
}
