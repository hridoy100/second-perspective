import type { Condition, ReframeResult } from "../types";

// Used only when Supabase env vars are missing, so the UI can be previewed offline.
export async function mockReframe(args: { condition: Condition; thought: string }): Promise<ReframeResult> {
  await new Promise((r) => setTimeout(r, 900));
  return {
    entry_id: null,
    crisis: false,
    condition: args.condition,
    analysis: { summary: "Feeling discouraged after a setback.", themes: ["rejection"], thinking_traps: ["overgeneralizing"] },
    reframe:
      "[Mock response: Supabase is not configured] It's understandable to feel this way after a setback. One outcome is a single data point, not a verdict on your future. Many people face several setbacks before things work out. A small next step could be writing down one thing you'd do differently next time.",
    segments:
      args.condition === "video"
        ? [
            {
              id: "mock-1",
              video_id: "M7lc1UVf-VE", // YouTube's public IFrame API demo video, used as a placeholder
              channel: "Placeholder channel",
              title: "Placeholder video (replace with curated segments)",
              start_seconds: 10,
              end_seconds: 70,
              speaker_context: "Placeholder speaker",
              challenge: "Faced repeated rejection early in their career",
              how_they_coped: "Kept a record of small wins and asked for feedback",
              summary: "Placeholder summary.",
              themes: ["rejection"],
              content_warnings: [],
              why: "Like you, this speaker took a rejection as a sign they'd never make it, and describes how that view changed over time.",
            },
          ]
        : [],
  };
}
