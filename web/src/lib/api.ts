import { FunctionsHttpError } from "@supabase/supabase-js";
import { isConfigured, supabase } from "./supabase";
import type {
  Condition, DroppedSuggestion, EmotionRating, EnhanceChoice, Order, Ratings, ReframeResult, RewriteResult, Severity, WritingHelp, WritingLog,
  WritingSuggestion,
} from "../types";
import { mockReframe, mockRewrite, mockSuggest } from "./mock";
import { getParticipant, recordLocalEvent } from "./session";
import { clearAccess, getAccess, getModelSettings, saveAccess, type ModelCatalog, type StudyAccess } from "./studyAccess";

export const localPreview = import.meta.env.DEV && !isConfigured;

export async function createParticipant(
  name: string,
  order: Order,
  code: string,
  groups: { enhance: EnhanceChoice; writing_help: WritingHelp },
): Promise<{ id: string; enhance: boolean; writingHelp: WritingHelp }> {
  if (localPreview) return { id: crypto.randomUUID(), enhance: groups.enhance === "on", writingHelp: groups.writing_help };
  if (!supabase) throw new Error("Study access is unavailable. Contact the researcher.");
  const access = await invoke<StudyAccess & { enhance?: boolean; writing_help?: WritingHelp }>("start-session", {
    name, order, code, ...groups,
  });
  const { enhance, writing_help, ...rest } = access;
  saveAccess(rest);
  return { id: access.id, enhance: !!enhance, writingHelp: writing_help ?? "off" };
}

/** Change a running session's groups (researcher, from Settings). Returns what the server saved. */
export async function updateGroups(
  participant_id: string,
  change: { enhance?: boolean; writing_help?: WritingHelp },
): Promise<{ enhance: boolean; writingHelp: WritingHelp }> {
  if (localPreview) {
    const participant = getParticipant();
    if (participant?.id !== participant_id) throw new Error("Session unavailable.");
    return {
      enhance: change.enhance ?? participant.enhance ?? false,
      writingHelp: change.writing_help ?? participant.writingHelp ?? "off",
    };
  }
  const r = await invoke<{ enhance: boolean; writing_help: WritingHelp }>("start-session", { action: "set_groups", participant_id, ...change });
  return { enhance: r.enhance, writingHelp: r.writing_help };
}

/** Word-replacement suggestions (if the participant's group has them) and a severity score for a draft thought. */
export async function writeAssist(args: {
  participant_id: string;
  situation: string;
  text: string;
  severity: boolean;
}): Promise<{ severity: Severity | null; suggestions: WritingSuggestion[]; dropped?: DroppedSuggestion[] }> {
  if (!isConfigured || !supabase) return { severity: null, suggestions: [] };
  try {
    return await invoke<{ severity: Severity | null; suggestions: WritingSuggestion[]; dropped?: DroppedSuggestion[] }>("reframe", { action: "write_assist", ...args });
  } catch {
    return { severity: null, suggestions: [] }; // optional
  }
}

export async function requestReframe(args: {
  participant_id: string;
  condition: Condition;
  round: 1 | 2;
  scenario: string;
  situation: string;
  thought: string;
  emotion?: string;
  emotions?: EmotionRating[];
  belief_before?: number;
  emotion_before?: number;
  writing?: WritingLog;
}): Promise<ReframeResult> {
  if (!isConfigured || !supabase) return mockReframe(args);
  return invoke<ReframeResult>("reframe", args);
}

/** AI feedback on the participant's own rewrite of their thought. Situation and thought are read from the entry server-side. */
export async function requestRewriteFeedback(args: {
  participant_id: string;
  entry_id: string | null;
  rewrite: string;
  traps_selected: string[];
  suggestions_shown?: number;
  suggestions_accepted?: AcceptedSuggestion[];
}): Promise<RewriteResult> {
  if (!isConfigured || !supabase || !args.entry_id) return mockRewrite();
  return invoke<RewriteResult>("rewrite", args);
}

export type AcceptedSuggestion = { kind: "start" | "continue"; text: string };

/** Type-ahead ghost text for the rewrite box: a full suggestion when `text` is empty, else a continuation. */
export async function suggestRewrite(args: { participant_id: string; entry_id: string | null; text: string }): Promise<string> {
  if (!isConfigured || !supabase || !args.entry_id) return mockSuggest(args.text);
  try {
    const r = await invoke<{ suggestion?: string }>("rewrite", { action: "suggest", ...args });
    return r.suggestion ?? "";
  } catch {
    return ""; // suggestions are optional
  }
}

export function fetchModelCatalog(id: string) {
  return invoke<ModelCatalog>("start-session", { action: "models", participant_id: id });
}

async function invoke<T>(name: string, body: object): Promise<T> {
  const access = getAccess();
  const sessionEndpoint = name === "start-session";
  const starting = sessionEndpoint && !("action" in body);
  const { data, error } = await supabase!.functions.invoke(name, {
    body: sessionEndpoint ? body : { ...body, settings: getModelSettings() },
    headers: !starting && access ? { "x-study-session": access.token } : {},
  });
  if (error) {
    let msg = starting
      ? "Could not reach the study sign-in service. Check your connection and try again."
      : "Could not reach the study service. Please try again.";
    if (error instanceof FunctionsHttpError) {
      const status = error.context.status;
      if (starting) {
        msg = status === 404
          ? "Study sign-in is unavailable. Ask the researcher to deploy the start-session function."
          : `Study sign-in is unavailable (HTTP ${status}). Contact the researcher.`;
      }
      if (!starting && status === 401 && getAccess()?.id === access?.id) {
        clearAccess();
        window.location.hash = "/";
      }
      try {
        const b = await error.context.json();
        if (typeof b?.error === "string") msg = b.error;
      } catch {
        /* keep default */
      }
    }
    throw new Error(msg);
  }
  return data as T;
}

export async function sendFeedback(participant_id: string, entry_id: string | null, r: Ratings): Promise<void> {
  if (!supabase) return;
  const { emotions_after, ...row } = r;
  const { error } = await supabase.from("feedback").insert({ participant_id, entry_id, ...row });
  if (error) throw new Error(error.message);
  if (emotions_after && emotions_after.length > 0) {
    logEvent(participant_id, entry_id, "emotions_after", { emotions_after });
  }
}

/** Fire-and-forget interaction log; never blocks the UI. */
export function logEvent(participant_id: string | undefined, entry_id: string | null, type: string, payload?: object) {
  if (participant_id) recordLocalEvent(type, entry_id, payload);
  if (!supabase || !participant_id) return;
  supabase
    .from("events")
    .insert({ participant_id, entry_id, type, payload: payload ?? null })
    .then(({ error }) => error && console.warn("logEvent failed", error.message));
}

export async function saveStudyResponse(
  participant_id: string,
  section: "comparison" | "video_diary",
  answers: Record<string, unknown>,
): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("study_responses").insert({ participant_id, section, answers });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------- researcher analysis

export type NarrativeCodes = { permanence: number; self_blame: number; agency: number; absolutes: number; note: string | null };
export type NarrativeRow = {
  entry_id: string;
  participant_id: string | null;
  participant: string | null;
  /** Between-subjects groups (null for entries without a participant). */
  enhance: boolean | null;
  writing_help: WritingHelp | null;
  suggestions_shown: number;
  suggestions_accepted: number;
  severity_first: number | null;
  severity_final: number | null;
  condition: "text" | "video";
  round: number | null;
  scenario: string | null;
  created_at: string;
  thought: string;
  rewrite: string | null;
  rewrite_assessment: string | null;
  belief_before: number | null;
  belief_after: number | null;
  belief_rewrite: number | null;
  traps_before: number;
  traps_after: number | null;
  thought_codes: NarrativeCodes | null;
  rewrite_codes: NarrativeCodes | null;
};
export type NarrativeData = { rows: NarrativeRow[]; pending: number; coded: number; coder: string };

/** Researchers only: every entry with its final rewrite and narrative codes (codes new texts as it goes). */
export async function fetchNarrative(adminToken: string): Promise<NarrativeData> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.functions.invoke("analysis", { body: { limit: 40 }, headers: { "x-admin-token": adminToken } });
  if (error) {
    let msg = "Could not load the analysis.";
    if (error instanceof FunctionsHttpError) {
      if (error.context.status === 403) msg = "Forbidden: that admin token isn't right.";
      try {
        const b = await error.context.json();
        if (typeof b?.error === "string" && error.context.status !== 403) msg = b.error;
      } catch {
        /* keep default */
      }
    }
    throw new Error(msg);
  }
  return data as NarrativeData;
}
