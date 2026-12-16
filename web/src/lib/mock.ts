import type { ClarifyQuestion, Condition, EmotionRating, FollowUpKind, ReframeResult, RewriteResult, StoryMoment, Support, VideoBridge } from "../types";

// Three real moments from the verified clip library (two speakers), so the preview plays the storyline as built.
const MOCK_STORYLINE: StoryMoment[] = [{"chapter": "felt", "segment_id": "yt_Cn3WPb6GJlI_118", "video_id": "Cn3WPb6GJlI", "channel": "Smile 2 Jannah", "title": "WHEN I FAILED MY A-LEVEL EXAMS", "speaker_context": "Speaker recounting their experience with A-level exam results", "challenge": "The speaker failed to achieve the required grades in one subject for university admission.", "how_they_coped": "They reflected on their effort, accepted the setback without blaming God, and found out they were still accepted to university despite the lower grade.", "content_warnings": [], "start_seconds": 148, "end_seconds": 174, "clip_start": 118, "clip_end": 221, "stage": "low_point", "arc": {"stages": [{"stage": "setback", "start": 118}, {"stage": "low_point", "start": 148}, {"stage": "coping", "start": 176}, {"stage": "turning_point", "start": 202}, {"stage": "now", "start": 208}], "tone": [[118, 0], [125, 0], [131, 0], [138, 0], [148, -1], [156, -2], [164, -2], [169, -2], [176, 1], [183, 1], [189, 1], [196, 0], [202, 1], [208, 2], [214, 2]]}, "label": "Results that felt like the end", "why": "Like you, this speaker took one disappointing result as a sign they would not get where they hoped.", "differs": "Their results were A-levels for university entry, not a single course exam."}, {"chapter": "turn", "segment_id": "yt_j_zo2uVc75E_37", "video_id": "j_zo2uVc75E", "channel": "Doctor A", "title": "How I Got Into My Dream Medical School", "speaker_context": "Doctor Ajay recounting his journey to medical school", "challenge": "He was initially relaxed and unfocused in 11th grade, risking failure to get into medical school.", "how_they_coped": "He had an eye-opening moment in 12th grade that motivated him to study seriously and improve his performance.", "content_warnings": [], "start_seconds": 124, "end_seconds": 152, "clip_start": 37, "clip_end": 161, "stage": "turning_point", "arc": {"stages": [{"stage": "now", "start": 37}, {"stage": "setback", "start": 59}, {"stage": "low_point", "start": 124}, {"stage": "turning_point", "start": 131}], "tone": [[37, 1], [42, 0], [43, 1], [47, 2], [52, 1], [57, 0], [59, 0], [61, 1], [63, 2], [68, 0], [72, 1], [76, 1], [78, 1], [79, 1], [80, 1], [82, 2], [84, 1], [86, -1], [89, 0], [91, 1], [97, -1], [98, 0], [100, 1], [105, 1], [106, 1], [110, 0], [111, 0], [117, 1], [120, 1], [124, -1], [129, -2], [131, 1], [134, 0], [136, 0], [140, -1], [144, 1], [149, 1], [151, 1], [155, 1], [160, 1]]}, "label": "Deciding it was not over", "why": "This speaker describes the moment a setback on the way to medical school stopped feeling final.", "differs": "He was applying to medical school, a longer road than one course."}, {"chapter": "helped", "segment_id": "yt_Cn3WPb6GJlI_118", "video_id": "Cn3WPb6GJlI", "channel": "Smile 2 Jannah", "title": "WHEN I FAILED MY A-LEVEL EXAMS", "speaker_context": "Speaker recounting their experience with A-level exam results", "challenge": "The speaker failed to achieve the required grades in one subject for university admission.", "how_they_coped": "They reflected on their effort, accepted the setback without blaming God, and found out they were still accepted to university despite the lower grade.", "content_warnings": [], "start_seconds": 176, "end_seconds": 202, "clip_start": 118, "clip_end": 221, "stage": "coping", "arc": {"stages": [{"stage": "setback", "start": 118}, {"stage": "low_point", "start": 148}, {"stage": "coping", "start": 176}, {"stage": "turning_point", "start": 202}, {"stage": "now", "start": 208}], "tone": [[118, 0], [125, 0], [131, 0], [138, 0], [148, -1], [156, -2], [164, -2], [169, -2], [176, 1], [183, 1], [189, 1], [196, 0], [202, 1], [208, 2], [214, 2]]}, "label": "Finding another way forward", "why": "Here the first speaker describes what they did next, which echoes the small next step in your response.", "differs": ""}];
// One alternate for the first moment, so "Show another video" can be tried in the preview.
MOCK_STORYLINE[0].alternates = [{"chapter": "felt", "segment_id": "yt_Ykay4eNuI9w_52", "video_id": "Ykay4eNuI9w", "channel": "Robin Waldun", "title": "So... I Just Got Rejected From My PhD", "speaker_context": "Person recounting their experience applying for a PhD program", "challenge": "They were rejected from a PhD candidacy at the University of Melbourne despite strong grades and recommendations.", "how_they_coped": "After initial disappointment, they felt a weight lifted and became excited about continuing their existing work on YouTube and other pursuits.", "content_warnings": [], "start_seconds": 52, "end_seconds": 97, "clip_start": 52, "clip_end": 167, "stage": "setback", "arc": {"stages": [{"stage": "setback", "start": 52}, {"stage": "low_point", "start": 105}, {"stage": "coping", "start": 137}, {"stage": "now", "start": 154}], "tone": [[52, 0], [55, 0], [58, 0], [60, 0], [63, 0], [66, 0], [68, -1], [71, 0], [74, 1], [77, 1], [80, 1], [83, 1], [85, 1], [88, 1], [90, 1], [92, 1], [94, 1], [96, 1], [98, -1], [101, 0], [105, -1], [106, -1], [110, 0], [112, 0], [116, 0], [118, 0], [120, 0], [123, 0], [125, 0], [127, -1], [129, -2], [131, -2], [133, -2], [135, -1], [137, 0], [141, -1], [144, -1], [146, 1], [148, 2], [151, 2], [154, 1], [156, 1], [158, 1], [161, 1], [164, 1], [165, 1]]}, "label": "Rejected despite strong grades", "why": "This speaker also expected a yes and took the rejection as a verdict on their ability.", "differs": "It was a PhD application, not a course exam."}];

// And one for the second, from the first speaker's video, so a swap changes two of the three moments (the third has
// none, so the page says it stays).
MOCK_STORYLINE[1].alternates = [{ ...MOCK_STORYLINE[0].alternates[0], chapter: "turn", start_seconds: 105, end_seconds: 137, stage: "low_point",
  label: "Letting go of the plan", why: "This speaker describes the point where the rejection stopped feeling like the end of the road.", differs: "" }];

// Used only when Supabase env vars are missing, so the UI can be previewed offline.
export async function mockReframe(args: {
  condition: Condition;
  thought: string;
  emotions?: EmotionRating[];
  support?: Support;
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
    analysis: {
      summary: "Feeling discouraged after a setback.",
      themes: ["rejection"],
      thinking_traps: ["overgeneralizing"],
      parts: {
        acknowledge: `[Mock: ${args.support?.mode ?? "perspective"} · ${args.support?.tone ?? "balanced"}] It's understandable to feel this way after a setback you worked hard for.`,
        perspective: "One outcome is a single data point, not a verdict on your future. Many people face several setbacks before things work out.",
        next_step: "A small next step could be writing down one thing you'd do differently next time.",
      },
      story: {
        setback: "A setback I worked hard for",
        low_point: args.thought.split(/[.!?]/)[0].slice(0, 60),
        turning_point: "One outcome, not a verdict",
        next_step: "Note one thing to change",
      },
    },
    reframe:
      "[Mock response: Supabase is not configured] It's understandable to feel this way after a setback. One outcome is a single data point, not a verdict on your future. Many people face several setbacks before things work out. A small next step could be writing down one thing you'd do differently next time.",
    storyline: args.condition === "video" ? MOCK_STORYLINE : [],
    segments:
      args.condition === "video" && !MOCK_STORYLINE.length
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
              differs: "The speaker was further along in their career, and the setback was a job offer rather than a paper.",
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

export async function mockClarify(args: { scenario: string }): Promise<ClarifyQuestion[]> {
  await new Promise((r) => setTimeout(r, 500));
  return [
    ...(args.scenario === "internship" || args.scenario === "layoff"
      ? [{ question: args.scenario === "internship" ? "What field was the internship in?" : "What field is your work in?", options: ["Tech / software", "Finance / business", "Engineering", "Science / healthcare", "Creative / media", "Retail / service"] }]
      : []),
    { question: "What worries you most about this?", options: ["What others will think", "My future plans", "Whether I'm good enough", "Wasted effort"] },
    ...(args.scenario === "own" ? [{ question: "Has something like this happened before?", options: ["First time", "A few times", "Often"] }] : []),
  ];
}

export async function mockFollowUp(args: { kind: FollowUpKind; support: Support; message: string }): Promise<{ reply: string }> {
  await new Promise((r) => setTimeout(r, 700));
  const replies: Record<FollowUpKind, string> = {
    message: "Thanks for adding that. It makes sense that this part weighs on you most.",
    restyle: `Here it is again, ${args.support.tone} and focused on ${args.support.mode === "listen" ? "how it feels" : args.support.mode === "plan" ? "what to do next" : "another way to see it"}.`,
    not_fit: "Sorry that missed the mark. Let me try it another way: this one result tells you less about you than it feels like right now.",
    next_step: "One small step: write down the single piece of feedback you'd most like to act on, and pick a day this week to start.",
  };
  return { reply: `[Mock reply] ${replies[args.kind]}` };
}

export async function mockVideoBridge(moments: StoryMoment[]): Promise<{ bridge: VideoBridge }> {
  await new Promise((r) => setTimeout(r, 700));
  return {
    bridge: {
      intro: "[Mock] These videos are here because they speak to the part of your thought that says this one setback decides everything.",
      moments: moments.map((m, i) => ({
        n: i + 1,
        relates: `Like you, this person (${m.speaker_context || m.channel}) went through something that felt final at the time.`,
        learn: "It's a reminder that how it feels right now isn't the whole story.",
      })),
      takeaway: "As you watch, notice the moment their view starts to shift.",
    },
  };
}

export async function mockAnonymize(texts: string[]): Promise<string[]> {
  await new Promise((r) => setTimeout(r, 500));
  return texts.map((t) => t.replace(/\b[A-Z][a-z]+ (University|College|Inc|Labs?)\b/g, "[an organization]"));
}

export async function mockSuggest(text: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 400));
  return text.trim() ? "but it's one setback, not the whole story" : "This hurts, but it was one decision, not a verdict on me.";
}

// Researcher video review (#/videos) in preview mode: one real clip from the library shown as a candidate.
const MOCK_DISCOVERY = {"candidates": [{"video_id": "481aTyNjJwM", "title": "Severance, Family & What's Next-After 18 Years in Tech in China", "channel": "Dad How", "start_seconds": 466, "end_seconds": 548, "speaker_context": "Tech professional reflecting after layoff", "challenge": "Was laid off after 18 years in tech, facing financial anxiety and uncertainty about next steps", "how_they_coped": "Paused the immediate job search to reflect on interests and explore new possibilities beyond tech", "summary": "After being laid off, the speaker feels anxious about household expenses and fears repeating the same cycle at a new company. Instead of rushing into another job, they take time to consider other interests like history and volunteering, opening up new possibilities for their future.", "themes": ["career uncertainty / job loss", "failure/setbacks", "rejection"], "content_warnings": [], "id": "mock_yt_481aTyNjJwM_466", "scenario": "layoff", "score": 4, "reason": "First-person layoff story that moves from self-doubt to a new routine.", "arc": {"stages": [{"stage": "setback", "start": 466}, {"stage": "low_point", "start": 491}, {"stage": "turning_point", "start": 498}, {"stage": "coping", "start": 506}, {"stage": "now", "start": 537}], "tone": [[466, 0], [473, 0], [491, -1], [498, -1], [506, 1], [522, 1], [530, 1], [537, 2]]}, "gap": {"scenario": "layoff", "concern": "self-worth", "chapters": ["turn"], "source": "participant"}}], "waiting": [{"video_id": "Cn3WPb6GJlI", "title": "Example video waiting for its transcript", "channel": "Example channel", "duration": 612, "found_by": "how I got over failing my exams", "note": "student's own exam story"}], "gaps": [{"id": 1, "created_at": "2026-12-12T17:00:00Z", "source": "participant", "scenario": "internship", "concern": "comparison", "chapters": ["turn"], "status": "searched", "queries": ["how I got over internship rejection", "rejected from every internship story", "what I learned after not getting an internship"], "note": "4 new videos queued"}]};

export async function mockDiscover(body: Record<string, unknown>): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 400));
  if (body.action === "list") return MOCK_DISCOVERY;
  if (body.action === "search") return { gap_id: 2, searching: true, note: null };
  return { ok: true };
}
