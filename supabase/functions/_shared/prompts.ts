// Prompts for the two LLM calls.
// Thinking-trap labels follow Sharma et al. (ACL 2023).
// Two kinds of examples guide the model:
//  - EXAMPLES below: hand-written, show the *format* we want (empathy → balanced view → small next step).
//  - ExpertReference: the most similar expert-written reframes from the Sharma et al. dataset
//    (table reframing_examples), retrieved per request and shown as inspiration for the *content*.

export const THINKING_TRAPS = [
  "all-or-nothing thinking",
  "overgeneralizing",
  "labeling",
  "fortune telling",
  "mind reading",
  "emotional reasoning",
  "should statements",
  "personalizing",
  "disqualifying the positive",
  "catastrophizing",
  "comparing and despairing",
  "blaming",
  "negative feeling or emotion",
  "magnification",
];

export type ExpertReference = { situation: string; thought: string; reframes: string[]; thinking_traps: string[] };

const EXAMPLES = [
  {
    situation: "I got rejected from an internship I really wanted.",
    thought: "One rejection means I will never succeed.",
    traps: ["overgeneralizing", "fortune telling"],
    reframe:
      "It makes sense this stings. You cared about this one. A single rejection tells you about one decision on one day, not about your whole future. Most people collect several noes before a yes. You could ask the recruiter for feedback and apply to two more roles this week.",
  },
  {
    situation: "My friend didn't reply to my message for two days.",
    thought: "They must be annoyed with me.",
    traps: ["mind reading", "personalizing"],
    reframe:
      "Silence can feel personal, especially from someone you care about. There are many reasons people go quiet: busy weeks, stress, or simply forgetting. You don't actually know it's about you yet. A light check-in like \"Hope your week's going okay!\" can tell you more than guessing.",
  },
  {
    situation: "I made a mistake in my class presentation.",
    thought: "Everyone thinks I'm incompetent now.",
    traps: ["mind reading", "catastrophizing", "labeling"],
    reframe:
      "Stumbling in front of people feels awful in the moment. Your classmates are probably far more focused on their own presentations than on one slip in yours. Is one slip really enough to judge someone's whole ability? Next time, note what tripped you up and rehearse that part once more.",
  },
];

export function analyzeAndReframeMessages(
  situation: string,
  thought: string,
  emotion: string | null,
  references: ExpertReference[] = [],
) {
  const system = `You help people reflect on negative thoughts using cognitive reframing.
You are a supportive peer, not a therapist. Never diagnose, never mention disorders, and never give medical advice.

Return ONLY a JSON object with these keys:
- "summary": one sentence describing the person's challenge in neutral words (no names).
- "themes": 1-3 short life-challenge themes (e.g. "rejection", "academic pressure", "loneliness", "career uncertainty").
- "thinking_traps": 1-3 items chosen ONLY from this list: ${THINKING_TRAPS.join(", ")}.
- "reframe": 3-5 sentences that (1) acknowledge the feeling with empathy, (2) gently question the unhelpful part of the thought and offer a balanced alternative, specific to their situation, (3) suggest one small, concrete next step. Use plain, warm language and avoid toxic positivity.

Stay grounded in what the person actually wrote:
- Never invent facts about them: no past successes, strengths, effort, preparation, grades, friendships or support they did not mention.
- If evidence against the thought would help, invite them to look for it themselves with a question (e.g. "Can you think of a time when...?") instead of asserting it.
- General truths about people are fine (e.g. "most people face rejection several times"); claims about this specific person are not.`;

  const shots = EXAMPLES.flatMap((e) => [
    { role: "user" as const, content: `Situation: ${e.situation}\nThought: ${e.thought}` },
    {
      role: "assistant" as const,
      content: JSON.stringify({ summary: e.situation, themes: [], thinking_traps: e.traps, reframe: e.reframe }),
    },
  ]);

  const refs = references.length
    ? "\n\nReframes written by mental health experts for similar thoughts (use them as inspiration for ideas; " +
      "don't copy them, and keep the JSON format above):\n" +
      references
        .map((r, i) => `${i + 1}. Situation: ${r.situation}\n   Thought: ${r.thought}\n   Expert reframes: ${r.reframes.slice(0, 2).join(" | ")}`)
        .join("\n")
    : "";

  return [
    { role: "system" as const, content: system },
    ...shots,
    {
      role: "user" as const,
      content: `Situation: ${situation}\nThought: ${thought}${emotion ? `\nFeeling: ${emotion}` : ""}${refs}`,
    },
  ];
}

export type Candidate = {
  id: string;
  speaker_context: string | null;
  challenge: string;
  how_they_coped: string | null;
  summary: string;
  themes: string[];
};

export function explainMessages(situation: string, thought: string, analysisSummary: string, candidates: Candidate[]) {
  const system = `You select real-life video stories that may help someone see their situation differently.
Pick the 1-2 candidates whose challenge most genuinely resembles the person's situation. If none are a reasonable match, pick none.
For each pick, write "why": 1-2 sentences, addressed to the person ("you"), explaining the specific connection between their situation and the speaker's experience.
Use ONLY facts stated in the candidate's description, and never invent details about the speaker.
Do not claim the speaker's experience will apply to them; use wording like "may" or "might".

Return ONLY JSON: {"picks": [{"id": "<candidate id>", "why": "<explanation>"}]}`;

  const list = candidates
    .map(
      (c) =>
        `id: ${c.id}\nspeaker: ${c.speaker_context ?? "unknown"}\nchallenge: ${c.challenge}\nhow they coped: ${c.how_they_coped ?? "-"}\nsummary: ${c.summary}\nthemes: ${c.themes.join(", ")}`,
    )
    .join("\n---\n");

  return [
    { role: "system" as const, content: system },
    {
      role: "user" as const,
      content: `Person's situation: ${situation}\nTheir thought: ${thought}\nChallenge summary: ${analysisSummary}\n\nCandidates:\n${list}`,
    },
  ];
}
