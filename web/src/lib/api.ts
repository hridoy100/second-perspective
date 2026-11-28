import { FunctionsHttpError } from "@supabase/supabase-js";
import { isConfigured, supabase } from "./supabase";
import type { Condition, Order, Ratings, ReframeResult } from "../types";
import { mockReframe } from "./mock";

export async function createParticipant(id: string, name: string, order: Order): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("participants").insert({ id, name, condition_order: order });
  if (error) throw new Error(error.message);
}

export async function requestReframe(args: {
  participant_id: string;
  condition: Condition;
  round: 1 | 2;
  situation: string;
  thought: string;
  emotion?: string;
  belief_before?: number;
  emotion_before?: number;
}): Promise<ReframeResult> {
  if (!isConfigured || !supabase) return mockReframe(args);
  const { data, error } = await supabase.functions.invoke("reframe", { body: args });
  if (error) {
    let msg = "Something went wrong. Please try again.";
    if (error instanceof FunctionsHttpError) {
      try {
        const b = await error.context.json();
        if (b?.error) msg = b.error;
      } catch {
        /* keep default */
      }
    }
    throw new Error(msg);
  }
  return data as ReframeResult;
}

export async function sendFeedback(participant_id: string, entry_id: string | null, r: Ratings): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("feedback").insert({ participant_id, entry_id, ...r });
  if (error) throw new Error(error.message);
}

/** Fire-and-forget interaction log; never blocks the UI. */
export function logEvent(participant_id: string | undefined, entry_id: string | null, type: string, payload?: object) {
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
