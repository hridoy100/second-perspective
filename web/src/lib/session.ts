import type { Before, Participant, ReframeResult } from "../types";

// sessionStorage: survives a page refresh during a session, cleared when the tab closes.
const P_KEY = "bt.participant";
const R_KEY = "bt.lastResult";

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

export type StoredResult = { situation: string; thought: string; round: 1 | 2; before: Before; result: ReframeResult };
export const getLastResult = () => read<StoredResult>(R_KEY);
export const setLastResult = (r: StoredResult | null) => write(R_KEY, r);
