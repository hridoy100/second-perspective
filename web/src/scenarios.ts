// Situations participants can pick instead of sharing their own. Each vignette is written as "you"
// so the participant can imagine it happening to them; they then write the thought in their own words.
// Keep vignettes mild, everyday and non-graphic. The `id` is stored in entries.scenario.

export type Scenario = {
  id: string;
  label: string;
  category: "Work & Career" | "Academics" | "Social" | "Relationships" | "Activities";
  teaser: string; // one line on the card
  vignette: string; // shown after picking, and sent to the AI as the situation
  exampleThought: string; // placeholder only, never pre-filled
};

export const OWN_SCENARIO = "own";

export const SCENARIOS: Scenario[] = [
  {
    id: "layoff",
    label: "Laid off",
    category: "Work & Career",
    teaser: "Your job is cut in a round of layoffs.",
    vignette:
      "You've worked at the same company for two years and thought things were going well. On Monday your manager books a short video call and tells you your role is being cut as part of a round of layoffs. Your last day is Friday. Afterwards you find out that a few people on your team were kept.",
    exampleThought: "They kept the people who were actually good. I wasn't.",
  },
  {
    id: "internship",
    label: "Internship rejection",
    category: "Work & Career",
    teaser: "A final-round rejection for an internship you really wanted.",
    vignette:
      "You applied for a summer internship you really wanted and made it to the final interview round. You felt the interview went reasonably well. Today an email arrives saying they've decided to go with other candidates. It doesn't say why.",
    exampleThought: "If I can't get this one, I'll never get anything good.",
  },
  {
    id: "peers",
    label: "Behind my peers",
    category: "Work & Career",
    teaser: "Classmates are posting job offers; you haven't heard back.",
    vignette:
      "Scrolling LinkedIn one evening, you see that three classmates from your program have posted about accepting full-time offers at well-known companies. You've applied to a lot of places and haven't heard back from most of them.",
    exampleThought: "Everyone is ahead of me and I'm wasting my life.",
  },
  {
    id: "imposter",
    label: "Feeling like a fraud",
    category: "Work & Career",
    teaser: "New role, and everyone else seems to know what they're doing.",
    vignette:
      "You started a new job three weeks ago. In today's team meeting people use terms you don't recognise and discuss tools you haven't used. When your manager asks for your opinion, you give a short, vague answer. Everyone else seems confident and quick.",
    exampleThought: "They're going to find out I don't belong here.",
  },
  {
    id: "feedback",
    label: "Critical review",
    category: "Work & Career",
    teaser: "Your manager says your work isn't at the level they expected.",
    vignette:
      "In your mid-year review, your manager says you've been missing details and that your work isn't yet at the level they expected for your role. They list three things to improve over the next few months. You had thought you were doing fine.",
    exampleThought: "I'm terrible at my job and I'm going to get fired.",
  },
  {
    id: "pitch",
    label: "Idea turned down",
    category: "Work & Career",
    teaser: "The project you pitched gets a polite no.",
    vignette:
      "For weeks you worked evenings on an idea for a new project and finally pitched it to a panel at a startup competition. They thanked you and said it wasn't a fit. Afterwards you see that the teams they picked had more polished slides.",
    exampleThought: "My ideas are worthless. I should stop trying.",
  },
  {
    id: "exam",
    label: "Bad exam grade",
    category: "Academics",
    teaser: "A midterm grade well below what you expected.",
    vignette:
      "You spent the past week preparing for a midterm in a core course for your major. When the grades come out, yours is well below what you expected and below the class average. Classmates in the group chat are comparing their scores.",
    exampleThought: "I'm just not smart enough for this major.",
  },
  {
    id: "presentation",
    label: "Presentation mistake",
    category: "Academics",
    teaser: "Your mind goes blank halfway through a class presentation.",
    vignette:
      "You're giving a 10-minute presentation to your class. Halfway through, your mind goes blank and you lose your place. You stop and look down at your notes for what feels like a long time, then rush through the rest. Nobody asks a question at the end.",
    exampleThought: "Everyone thinks I'm incompetent now.",
  },
  {
    id: "deadline",
    label: "Missed a deadline",
    category: "Academics",
    teaser: "You put off an assignment and ran out of time.",
    vignette:
      "You had two weeks for a major assignment but kept putting it off. The night before it was due you realised how much was left, stayed up late, and still submitted it a day late with a grade penalty. Your groupmates submitted their parts on time.",
    exampleThought: "I'm lazy and I'll never get my life together.",
  },
  {
    id: "friend",
    label: "Friend didn't reply",
    category: "Social",
    teaser: "A close friend has left your message on read for days.",
    vignette:
      "Three days ago you messaged a close friend asking if they wanted to meet up this weekend. The message shows as read, but there's no reply. Today you see a photo they posted, out with some other friends.",
    exampleThought: "They don't actually want to be friends with me.",
  },
  {
    id: "lonely",
    label: "Lonely in a new place",
    category: "Social",
    teaser: "You moved for school or work and haven't made friends yet.",
    vignette:
      "You moved to a new city two months ago. You go to classes or work, then come home and spend most evenings alone. You've chatted with a few people, but nobody has suggested meeting up. Back home, your old friends post photos together.",
    exampleThought: "Something is wrong with me. Nobody wants to be around me.",
  },
  {
    id: "breakup",
    label: "Relationship ended",
    category: "Relationships",
    teaser: "Your partner says they want to end things.",
    vignette:
      "You'd been with your partner for a year. This weekend they tell you, calmly, that they don't feel the same anymore and want to end the relationship. They say it isn't anything you did. Mutual friends seem to already know.",
    exampleThought: "I'll never find someone who actually wants to stay with me.",
  },
  {
    id: "family",
    label: "Family disappointed",
    category: "Relationships",
    teaser: "Your parents question your choice of study or career.",
    vignette:
      "On a call home you tell your parents you want to change your major (or career path) to something you enjoy more. There's a long pause. Your parent says they're worried you're throwing away your future, and mentions how well your cousin is doing.",
    exampleThought: "I'm a disappointment to my family.",
  },
  {
    id: "team",
    label: "Didn't make the team",
    category: "Activities",
    teaser: "Your name isn't on the club team roster.",
    vignette:
      "You tried out for a club sports team you'd been looking forward to joining all term. The roster is posted today and your name isn't on it, though two friends who tried out with you made it.",
    exampleThought: "I'm a failure at everything I try.",
  },
];

export const scenarioById = (id?: string | null) => SCENARIOS.find((s) => s.id === id);
