// Shared by the discover function: the situation cards, the clip judge and the story-arc labeller, kept in step with
// scripts/shortlist.py (SCENARIOS, STORY_QUERIES, SYSTEM) and scripts/arcs.py (SYSTEM). Generated from them; if you
// change a card or a prompt there, change it here too.

export const CARDS: Record<string, { label: string; about: string; queries: string[] }> = {
  "layoff": {
    "label": "Laid off",
    "about": "losing a job or role: being fired, laid off, made redundant or pushed out",
    "queries": [
      "I got fired from my job and felt like a failure",
      "I was laid off and didn't know what to do next",
      "losing my job made me question my worth"
    ]
  },
  "internship": {
    "label": "Internship rejection",
    "about": "being rejected for a job, internship, programme or application",
    "queries": [
      "I got rejected from a job I really wanted",
      "I applied everywhere and got rejected again and again",
      "after the rejection I thought I would never make it"
    ]
  },
  "exam": {
    "label": "Bad exam grade",
    "about": "doing badly in exams, grades or school, or feeling not smart enough",
    "queries": [
      "I failed my exams and felt stupid",
      "my grades were terrible in school and I thought I wasn't smart",
      "I dropped out because I was failing my classes"
    ]
  },
  "grad_reject": {
    "label": "Grad school rejections",
    "about": "being rejected by graduate schools: master's, PhD or other higher-study programmes",
    "queries": [
      "I got rejected from every grad school I applied to",
      "the PhD rejections made me feel I wasn't good enough",
      "I didn't get into the program I wanted and had to reapply"
    ]
  },
  "test_score": {
    "label": "Low test score",
    "about": "a low score on an entrance or language test (GRE, GMAT, IELTS, TOEFL) needed for higher studies",
    "queries": [
      "my GRE score was terrible and I thought my plans were over",
      "I failed the IELTS and had to retake it",
      "my test score was too low for the programs I wanted"
    ]
  },
  "funding": {
    "label": "No funding offer",
    "about": "missing out on a scholarship, assistantship or funding, or not being able to afford studies",
    "queries": [
      "I got in but couldn't afford it without a scholarship",
      "I didn't get the scholarship and felt worthless",
      "I had no funding and had to find another way to pay for my studies"
    ]
  },
  "research": {
    "label": "Research going nowhere",
    "about": "research or thesis work that isn't working, slow progress, or a hard time with an advisor",
    "queries": [
      "my experiments kept failing and I thought I wasn't cut out for research",
      "my PhD was going nowhere and I wanted to quit",
      "I dreaded meetings with my advisor because I had no results"
    ]
  },
  "paper": {
    "label": "Paper rejected",
    "about": "a research paper, article or thesis rejected or harshly reviewed",
    "queries": [
      "my paper got rejected and the reviews were brutal",
      "I got rejection after rejection from journals",
      "the reviewers tore my work apart and I took it personally"
    ]
  },
  "qualifier": {
    "label": "Failed a qualifying exam",
    "about": "failing a qualifying, comprehensive or defence exam in a graduate programme",
    "queries": [
      "I failed my qualifying exam and thought I would be kicked out",
      "I failed my defense the first time",
      "everyone in my cohort passed except me"
    ]
  },
  "govt_vs_corporate": {
    "label": "Government or corporate job",
    "about": "choosing between a secure government job and a private or corporate career, often against family expectations",
    "queries": [
      "I left my government job for the private sector and here is what happened",
      "my family wanted me to take a government job but I chose a corporate career",
      "I was scared to choose between a stable job and the career I wanted"
    ]
  },
  "industry_academia": {
    "label": "Industry or academia",
    "about": "choosing between an industry job and an academic or research path such as a PhD",
    "queries": [
      "why I left my PhD for an industry job",
      "I couldn't decide between a PhD and a job offer",
      "I chose academia over industry and how I feel about it now"
    ]
  },
  "bcs_higher": {
    "label": "BCS or higher studies",
    "about": "choosing between preparing for the BCS (Bangladesh Civil Service) or another civil service exam and going abroad for higher studies",
    "queries": [
      "BCS or higher study abroad, how I decided",
      "I gave up BCS preparation to study abroad",
      "my BCS journey and the pressure to choose a government career"
    ]
  },
  "friend": {
    "label": "Friend didn't reply",
    "about": "feeling ignored or left out by friends, or lonely",
    "queries": [
      "I felt so lonely, I had no friends",
      "my friends stopped talking to me and I felt left out",
      "I thought nobody wanted to be my friend"
    ]
  },
  "presentation": {
    "label": "Presentation mistake",
    "about": "making a mistake or freezing while speaking or performing in front of people",
    "queries": [
      "I froze on stage and was so embarrassed",
      "my first speech was a disaster and everyone saw it",
      "I was terrified of public speaking and messed it up"
    ]
  },
  "peers": {
    "label": "Behind my peers",
    "about": "comparing yourself with others and feeling behind or like an imposter",
    "queries": [
      "everyone around me was succeeding and I felt behind",
      "I compared myself to others and felt like a fraud",
      "I felt like an imposter who didn't belong there"
    ]
  },
  "team": {
    "label": "Didn't make the team",
    "about": "not being selected or given a lesser role: cut from a team, a tryout, a squad or a selection",
    "queries": [
      "I didn't make the team and was devastated",
      "I got cut from the squad and felt like a failure",
      "I wasn't picked and had to sit on the bench"
    ]
  },
  "imposter": {
    "label": "Feeling like a fraud",
    "about": "feeling like an imposter or out of your depth in a new job, role or school",
    "queries": [
      "I felt like a fraud and thought they would find out",
      "everyone in the room seemed smarter than me",
      "I didn't feel like I belonged in that job"
    ]
  },
  "feedback": {
    "label": "Critical review",
    "about": "receiving harsh criticism or a bad performance review at work or school",
    "queries": [
      "my boss told me my work wasn't good enough",
      "I got harsh criticism and took it personally",
      "the feedback hurt and I thought I was bad at my job"
    ]
  },
  "pitch": {
    "label": "Idea turned down",
    "about": "having an idea, project, pitch or business rejected by investors, judges or a panel",
    "queries": [
      "investors rejected my idea again and again",
      "everyone said no to my business idea",
      "I got rejection letters and almost gave up"
    ]
  },
  "deadline": {
    "label": "Missed a deadline",
    "about": "procrastinating, missing deadlines or feeling lazy and undisciplined",
    "queries": [
      "I kept procrastinating and felt lazy",
      "I missed the deadline and felt like I couldn't get my life together",
      "I had no discipline and kept putting things off"
    ]
  },
  "lonely": {
    "label": "Lonely in a new place",
    "about": "feeling lonely or without friends, especially after moving somewhere new",
    "queries": [
      "I moved to a new city and felt completely alone",
      "I was lonely and didn't have anyone to talk to",
      "I spent evenings alone and wondered what was wrong with me"
    ]
  },
  "breakup": {
    "label": "Relationship ended",
    "about": "a breakup, divorce or ending of a romantic relationship, or worrying about being single",
    "queries": [
      "after the breakup I thought nobody would ever love me",
      "my relationship ended and I was heartbroken",
      "I was still single and felt like something was wrong with me"
    ]
  },
  "family": {
    "label": "Family disappointed",
    "about": "family expectations, parents disapproving of your choices, or feeling like a disappointment",
    "queries": [
      "my parents were disappointed in my choices",
      "I felt like a disappointment to my family",
      "my family wanted me to have a different career"
    ]
  }
};

export const THEMES = ["rejection", "failure/setbacks", "academic pressure", "career uncertainty / job loss", "comparison / imposter feelings", "loneliness", "breakups", "procrastination / self-discipline", "family expectations", "starting over"];
export const TRAPS = ["all-or-nothing thinking", "overgeneralizing", "labeling", "fortune telling", "mind reading", "emotional reasoning", "should statements", "personalizing", "disqualifying the positive", "catastrophizing", "comparing and despairing", "blaming", "negative feeling or emotion", "magnification"];
/** Seconds of transcript per judge call, and the step between pieces (pieces overlap by half). */
export const WINDOW = 150;
export const STEP = 75;

export const JUDGE_SYSTEM = `You help researchers find short video moments for a study on cognitive reframing.
The study shows students a real person's story when they're upset about an everyday setback.

Situation cards:
${Object.entries(CARDS).map(([id, c]) => `- ${id}: ${c.about}`).join("\n")}

You get a piece of a video transcript; each line starts with its time in seconds.
Decide whether it contains a FIRST-PERSON story: the speaker describes a setback that happened to them (not advice,
statistics or someone else's story) that fits one of the cards, ideally with how they coped or how their view changed.
Judge the fit by the kind of setback and the feelings involved, not exact wording: a close parallel counts (e.g. being
given only a minor role on a team fits "team"; being pushed out of a job fits "layoff").

Return ONLY JSON:
{"fits": true/false,
 "scenario": "<card id or null>",
 "start": <seconds where the story begins, from the line times>,
 "end": <seconds where it ends; aim for 30-120 seconds; if the story continues past the piece, use the last time>,
 "score": <1-5: how well it would help a student facing that situation; 5 = clear personal setback + how they coped>,
 "safe": true/false (false if it describes violence, abuse, self-harm, suicide, drugs or sexual content),
 "content_warnings": ["e.g. strong language"],
 "speaker_context": "<who is speaking, only from the transcript, e.g. 'Entrepreneur recalling his first job'>",
 "challenge": "<one sentence: what happened to them>",
 "how_they_coped": "<one sentence, or null>",
 "summary": "<2-3 sentences, using only what is said>",
 "themes": [up to 3 from: ${THEMES.join(", ")}],
 "thinking_traps": [0-2 the speaker had, from: ${TRAPS.join(", ")}],
 "reason": "<one short sentence for the reviewer: why it fits or not>"}
Never invent facts that are not in the transcript. If it doesn't fit, return {"fits": false, "reason": "..."}.`;

export const ARC_SYSTEM = `You label the story arc of a short video clip for a study on cognitive reframing.
You get the clip's transcript lines, each starting with its time in seconds.

1. Split the clip into stages, in time order. Use only these stage names:
   - setback: what went wrong (the event itself)
   - low_point: how bad it felt; the hardest moment, doubts, harsh self-judgement
   - turning_point: the moment the view starts to shift (a realisation, a conversation, a decision)
   - coping: what they did or how they started to see it differently
   - now: where they are today, the outcome, or the lesson they now hold
   - advice: general advice to the viewer, not part of the speaker's own story
   A clip does not need every stage, a stage can appear more than once, and the order can differ from the list
   (a story may open with "now" and then look back). Do not invent stages the words don't support: a talk that
   only gives advice is one "advice" stage.
2. Rate the emotional tone of every line from -2 to 2:
   -2 = very low (despair, shame, hopelessness), -1 = low, 0 = neutral or factual, 1 = hopeful, 2 = strongly positive.

Return ONLY JSON:
{"stages": [{"stage": "<name>", "start": <seconds, a line time>}], "tone": [{"t": <line time>, "v": <-2..2>}]}
The first stage starts at the first line. Give exactly one tone item per line, using the line times given.`;

export const ARC_STAGES = ["setback", "low_point", "turning_point", "coping", "now", "advice"] as const;

const CHAPTER_NEED: Record<string, string> = {
  felt: "the speaker describing the setback and how low or doubtful it made them feel",
  turn: "the moment the speaker's view of the setback started to change (a realisation, a conversation, a decision)",
  helped: "what the speaker did next, how they coped, or where they are now",
};

/** Messages asking the AI for YouTube searches that may find first-person stories for a gap. No participant text. */
export function queryMessages(gap: { scenario: string | null; concern: string | null; themes: string[]; chapters: string[]; field?: string | null }) {
  const card = gap.scenario ? CARDS[gap.scenario] : undefined;
  return [
    {
      role: "system" as const,
      content: `You write YouTube searches that find real people telling their own story about a setback, for a study on
cognitive reframing. Write 3 short searches (4-9 words each) that read like the title of someone telling their own
story, in first person: "I got rejected from every internship", "my story of failing my exams", "storytime: I got
laid off". Never write "how to", "tips" or "ways to": those find advice videos, and the study needs one person telling
what happened to them, how it felt and how they got through it. Make the 3 searches differ from each other. Avoid news,
celebrity gossip and anything about self-harm.
If a field is given, put it in every search ("I got rejected from every software engineering internship").
Return only JSON {"queries": ["...", "...", "..."]}.`,
    },
    {
      role: "user" as const,
      content: JSON.stringify({
        situation: card ? card.about : "a personal setback",
        example_searches: card?.queries ?? [],
        field: gap.field ?? null,
        concern: gap.concern,
        themes: gap.themes,
        moments_needed: gap.chapters.map((c) => CHAPTER_NEED[c] ?? c),
      }),
    },
  ];
}

/** Messages asking the AI which found videos most likely hold a first-person story (scripts/shortlist.py TRIAGE). */
export function triageMessages(about: string, n: number, videos: { id: string; channel: string; minutes: number; title: string; description: string }[]) {
  return [
    {
      role: "system" as const,
      content: `You help researchers pick YouTube videos worth checking for a study.
They need moments where the speaker tells a FIRST-PERSON story about this kind of setback: ${about}.
From the list, choose up to ${n} videos most likely to contain such a story (use the title, the start of the description
and what you know about the channel): a vlog, storytime, interview or talk where someone says what happened to THEM.
Leave out advice and career-coach videos ("how to", "N ways", "tips"), explainers (psychology channels, TED-Ed),
motivational compilations, news, science, business advice and dating content, even when the topic matches.
Choose fewer if few fit, none if none do: an empty list is better than advice videos.
Return ONLY JSON: {"keep": [{"id": "<video id>", "why": "<whose story, in a few words>"}]}`,
    },
    { role: "user" as const, content: videos.map((v) => `${v.id} | ${v.channel} | ${v.minutes} min | ${v.title} | ${v.description}`).join("\n") },
  ];
}

/** The text a clip is embedded from (index-segments uses it too, so seeded and approved clips match). */
export function segmentText(r: Record<string, unknown>) {
  return [
    `Challenge: ${r.challenge}`,
    r.how_they_coped ? `How they coped: ${r.how_they_coped}` : "",
    `Summary: ${r.summary}`,
    `Themes: ${((r.themes as string[]) ?? []).join(", ")}`,
    `Thinking traps: ${((r.thinking_traps as string[]) ?? []).join(", ")}`,
    r.speaker_context ? `Speaker: ${r.speaker_context}` : "",
    r.transcript_excerpt ? `Excerpt: ${String(r.transcript_excerpt).slice(0, 1200)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Transcript windows for retrieval, as scripts/seed.mjs builds them: 2-3 lines, about 15-25 s, one per line start. */
export function buildWindows(seg: { id: string; start_seconds: number; end_seconds: number; transcript_lines: [number, string][] | null }) {
  const lines = (seg.transcript_lines ?? []).filter((l) => l[0] >= seg.start_seconds && l[0] < seg.end_seconds);
  const out = new Map<string, { id: string; segment_id: string; start_seconds: number; end_seconds: number; text: string }>();
  const endOf = (k: number) => (k + 1 < lines.length ? lines[k + 1][0] : seg.end_seconds);
  for (let i = 0; i < lines.length; i++) {
    let j = i;
    while (j + 1 < lines.length && j - i < 2 && endOf(j) - lines[i][0] < 15) j++;
    if (i === lines.length - 1 && i > 0) continue;
    const start = lines[i][0];
    const end = Math.max(start + 1, endOf(j));
    const id = `${seg.id}@${start}-${end}`;
    out.set(id, { id, segment_id: seg.id, start_seconds: start, end_seconds: end, text: lines.slice(i, j + 1).map((l) => l[1]).join(" ") });
  }
  return [...out.values()];
}
