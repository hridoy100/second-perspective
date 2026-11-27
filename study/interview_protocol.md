# Milestone 2: Formative Interview Protocol (draft)

**Goal:** learn how people want to receive cognitive reframes supported by other people's real-life stories:
what makes a story relatable, whether the "why this story" explanation is convincing, ideal clip length, and
what controls and content warnings they expect.

- **Participants:** 3–4 adults (18+), recruited from friends / the class
- **Length:** 30–45 min, in person or video call (participant uses the website themselves)
- **Materials:** the deployed site (one link per condition order), this sheet, a note-taking template
- **Data:** what they type, ratings, comparison and video-diary answers (saved in Supabase), our notes, and audio
  recording *only with permission*

The site walks the participant through the session: **Welcome → Version A → Version B → comparison questions →
video-diary concept → Done.** The interviewer's job is to prompt think-aloud and ask the verbal probes below.
Answers typed on the site are a backup, so the spoken discussion is the main data.

## Before the session
- [ ] Open the site and run one test entry for each condition (check the model responds and clips play)
- [ ] Decide condition order for this participant (P1, P3: text-first; P2, P4: video-first)
- [ ] Open the right link: `<site>/#/?order=text-first` or `<site>/#/?order=video-first`
      (or set it under "Researcher settings" on the welcome page)

## 1. Intro and consent (3 min)
"We're testing a prototype, not you. There are no right answers. Please use an example situation or
something everyday and low-stakes. You don't need to share anything personal. You can skip any question or stop
at any time. May we record audio for our notes?" Confirm they are 18+.

## 2. Warm-up: current habits (5 min)
1. When something small goes wrong (a bad grade, a rejection), what do you usually do to feel better or think it through?
2. Have you ever found it helpful to hear how someone else got through something similar? Where (friends, YouTube, podcasts, Reddit)?
3. What makes advice from others feel useful versus annoying?

## 3. Version A (8 min)
Participant enters their name, picks or writes a situation, reads the result, and fills in the ratings. **Think aloud.**
- What's your first reaction to this response?
- Does it feel specific to your situation? What part feels generic?

## 4. Version B (10 min)
Participant clicks "Continue to Version B". Same or new situation.
Ask the video probes in whichever version had the clips.
- (Video) What made you decide to watch or skip the clip?
- Does the "Why this story?" explanation convince you the clip is relevant? What would make it more convincing?
- Was the clip a good length? Shorter or longer?
- How did you feel about the speaker being a stranger? Did it matter who they were?
- Did the content note / skip / "not relevant" controls feel sufficient? What else would you want?

## 5. Comparison (5 min): the site's "Comparing the two versions" page
Let them fill it in, then follow up on their answers:
- Which version would you rather use, and why? Would you use either outside this study?
- Did seeing a real person change how much you trusted the reframe?
- What could make a video story feel inappropriate or harmful?

## 6. Video-diary concept (4 min): the site's mockup page
Let them look at the mockup first, then ask:
- Would you prefer speaking over typing? When?
- Any concerns about recording yourself (privacy, how it's interpreted)?
- Would you want to review or correct what the system understood before getting a response?

## 7. Wrap-up (2 min)
Anything we didn't ask that you think matters? Thank them.

## After the session (same day)
- Fill in the notes template: quotes, observed behaviours (skipped clip, re-read explanation, confusion points).
- Add issues to a running list: bug / usability / content / trust.

## Analysis
Affinity diagram over all notes → codebook (`codebook.md`) → 4–6 themes → design requirements (each requirement
traced to quotes or observations from at least 2 participants where possible).
