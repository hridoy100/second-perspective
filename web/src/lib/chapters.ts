import type { FocusPart } from "../types";

// Key moments as YouTube-style chapters: sorted by start time, each running until the next one starts, so they never
// overlap and together cover the whole clip. The AI picks moments with their own end times, which often overlap;
// chapters make the timeline and the moment list read in one clear order. Times are absolute video seconds.
export type Chapter = { part: FocusPart | null; from: number; to: number };

export function chaptersOf(parts: FocusPart[], start: number, end: number): Chapter[] {
  const starts: { part: FocusPart; at: number }[] = [];
  for (const part of [...parts].sort((a, b) => a.start_seconds - b.start_seconds)) {
    const at = Math.max(start, Math.min(end, part.start_seconds));
    if (at > end - 2) continue; // starts at the very end of the clip: nothing to watch
    if (starts.length && at - starts[starts.length - 1].at < 2) continue; // same moment twice
    starts.push({ part, at });
  }
  if (!starts.length) return [{ part: null, from: start, to: end }];
  const out: Chapter[] = [];
  // A short lead-in becomes part of the first moment; a longer one is its own untitled chapter.
  if (starts[0].at - start < 4) starts[0].at = start;
  else out.push({ part: null, from: start, to: starts[0].at });
  starts.forEach((s, i) => out.push({ part: s.part, from: s.at, to: i + 1 < starts.length ? starts[i + 1].at : end }));
  return out;
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
