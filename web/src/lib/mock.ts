import type { Condition, EmotionRating, ReframeResult, RewriteResult } from "../types";

// Used only when Supabase env vars are missing, so the UI can be previewed offline.
export async function mockReframe(args: {
  condition: Condition;
  thought: string;
  emotions?: EmotionRating[];
}): Promise<ReframeResult> {
  await new Promise((r) => setTimeout(r, 900));
  const sorted = [...(args.emotions ?? [])].sort((a, b) => (b.intensity ?? 0) - (a.intensity ?? 0));
  const top = sorted[0];
  const second = sorted[1];
  const topLabel = top ? `${top.emotion}${top.intensity ? ` (${top.intensity}/10)` : ""}` : "discouragement";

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
              why: top
                ? `Because you rated feeling ${topLabel}, we highlighted parts where this speaker reflects on early rejection, learns not to treat it as permanent, and takes a constructive next step.`
                : "Like you, this speaker took a rejection as a sign they'd never make it, and describes how that view changed over time.",
              focus_parts: [
                {
                  kind: "reflection",
                  title: "Stepping back from self-blame",
                  target_emotion: top?.emotion,
                  takeaway:
                    "Shows the speaker pausing to separate one painful outcome from their overall worth, easing the initial sting.",
                  quote: "One decision didn't define everything I could still build",
                  start_seconds: 12,
                  end_seconds: 30,
                },
                {
                  kind: "learning",
                  title: "What rejection actually meant",
                  target_emotion: second?.emotion ?? top?.emotion,
                  takeaway:
                    "Highlights the shift from 'I failed' to seeing gaps in timing and fit as useful information rather than a final verdict.",
                  quote: "Each setback gave me clearer feedback for the next try",
                  start_seconds: 31,
                  end_seconds: 50,
                },
                {
                  kind: "improvement",
                  title: "Building a realistic next step",
                  target_emotion: top?.emotion,
                  takeaway:
                    "Demonstrates a concrete change they made afterward—tracking small progress and asking for specific feedback.",
                  quote: "I started keeping notes on what I could adjust next time",
                  start_seconds: 51,
                  end_seconds: 68,
                },
              ],
            },
          ]
        : [],
  };
}

export async function mockRewrite(): Promise<RewriteResult> {
  await new Promise((r) => setTimeout(r, 700));
  return {
    crisis: false,
    assessment: "partly",
    still_traps: ["fortune telling"],
    feedback:
      "[Mock feedback: Supabase is not configured] You've moved away from judging yourself, which is a real shift. The word \"never\" still predicts the future as a fact. You might try \"it may take longer than I hoped\" instead.",
  };
}

export async function mockSuggest(text: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 400));
  return text.trim() ? "but it's one setback, not the whole story" : "This hurts, but it was one decision, not a verdict on me.";
}
