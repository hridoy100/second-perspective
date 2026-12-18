# Second Perspective

*Another way to see a hard moment.*

Report title: **Beyond Text: Experience-Grounded Cognitive Reframing with Real-Life Video Narratives**

A course research prototype (HCI, Milestone 3). Participants pick an everyday situation (or describe their own),
then write the negative thought it brings up. The site returns an AI-generated reframe they can keep talking through,
and in the *video* condition also a short storyline of moments from real people's YouTube videos, with why each was
chosen and where the speaker's situation differs. Participants then spot the thinking traps and rewrite the thought in
their own words, with AI feedback. Each participant tries both versions and compares them.

## Study flow

```mermaid
flowchart LR
    W["Welcome<br/>alias, consent, access code"] --> A
    subgraph A["Version A, then Version B (order counterbalanced)"]
        direction LR
        S["Pick a situation<br/>and write the thought"] --> R["Reframe<br/>+ follow-ups"]
        R --> V["Video storyline<br/>(video version only)"]
        V --> T["Rewrite the thought<br/>+ AI feedback, ratings"]
        R -.->|text version| T
        T --> U["Quick feedback<br/>SUS + 2 short questions"]
    end
    A --> C["Compare<br/>preference, what helped most"] --> D["Done<br/>summary, sharing choice"]
```

| | |
|---|---|
| ![Welcome page](docs/screenshots/1-welcome.png) **1. Welcome.** Alias, consent and how data is handled. | ![Picking a situation](docs/screenshots/2-write.png) **2. Pick a situation**, then write the thought it brings up. |
| ![The reframe](docs/screenshots/3-reframe.png) **3. The reframe**, in the response style they chose, with follow-ups by typing, dictating or (video version) a short voice chat. | ![The storyline](docs/screenshots/4-storyline.png) **4. The storyline** (video version): moments from different speakers, each with why it was chosen, where it differs, and “Show another video”. |
| ![Follow-up conversation](docs/screenshots/5-follow-up.png) **5. Follow-ups and rewriting.** Quick replies, then the participant rewrites the thought with help on thinking traps. | ![Usability questions](docs/screenshots/6-usability.png) **6. Quick feedback** after each version: the System Usability Scale and two optional lines. |
| ![Comparison questions](docs/screenshots/7-compare.png) **7. Compare** the two versions. | |

Screenshots come from the local preview (mock data); `node scripts/screenshots.mjs` retakes them.

```
GitHub Pages (static React site)
   │  supabase-js (public anon key)
   ▼
Supabase
   ├─ Postgres: participants, entries, feedback, events, study_responses, rewrites,
   │            segments, reframing_examples, videos + transcript_chunks (pgvector)
   └─ Edge Functions
        ├─ reframe         → safety check → gte-small embedding → similar expert reframes → LLM reframe
        │                    → (video) match_segments over verified clips → LLM "why this story" (uses their words)
        ├─ rewrite         → AI feedback on the participant's own rewrite of the thought
        └─ index-segments  → researchers only: embeds clips, expert examples and transcript chunks;
                             semantic search over the transcript corpus (used by scripts/shortlist.py)
   │  OpenAI-compatible HTTPS
   ▼
Groq (default) or OpenAI, selected in Settings
```

## Repository layout

```
web/                      React + Vite + TypeScript site (deployed to GitHub Pages)
  src/pages/              Welcome → Write → Result → Usability (×2 versions) → Compare → Done   (Diary: set aside, see lib/features.ts)
  src/components/         ReframeCard, StoryCard, RatingScale, CrisisNotice, Layout
  src/lib/                supabase client, api calls, session storage, mock mode
  src/scenarios.ts        hypothetical example situations for participants
supabase/
  migrations/             database schema + RLS + vector search function
  functions/reframe/      main pipeline
  functions/index-segments/  embeds curated clips and expert examples (batched)
  functions/_shared/      LLM client, prompts, safety screen, embeddings, CORS
data/
  segments.json           the curated clip collection (source of truth)
  reframing_examples.json 300 situations/thoughts with 600 expert reframes (Sharma et al., ACL 2023)
  README.md               curation rules and workflow
scripts/
  shortlist.py            transcript RAG for curation: search → fetch → index → mine → report → approve
  fetch_transcript.py     find and excerpt clips from YouTube transcripts
  seed.mjs                upload clips (default) or expert examples (--examples) + compute embeddings
  screenshots.mjs         retake the README screenshots from the local preview (headless Chrome)
docs/screenshots/         README screenshots
study/
  interview_protocol.md   M2 formative interview guide
.github/workflows/deploy.yml   builds web/ and publishes to GitHub Pages
PLAN.md                   milestone plan and decisions
```

## Run the site locally (no setup needed)

```bash
cd web && npm install && npm run dev
```

Without Supabase settings, the site runs in **preview mode** with mocked responses, which is useful for UI work.

### Local development with real API calls

1. Start Docker (or a compatible container runtime) and install the web dependencies with `npm ci --prefix web`.
2. Open `supabase/functions/.env`. On a fresh checkout, copy `supabase/functions/.env.example` there first.
   Set `OPENAI_API_KEY` to your local OpenAI key and `STUDY_ACCESS_CODE` to your quoted study code.
   Set `LLM_API_KEY` for Groq. These values stay in the gitignored server env file.
3. From the repository root, run `npm --prefix web run dev:local`. This starts local Supabase with the project
   migrations and points Vite at its gateway. The local database holds its own study data.
4. Begin a new study session and select **Settings → API provider → OpenAI**.

After editing the server env file on a running stack, run
`npx supabase@3.4.0 functions serve --env-file supabase/functions/.env` from the repository root
and reopen Settings to refresh the model list. GitHub Actions supplies the production key during deployment.

## One-time setup

### 1. Supabase
1. Create a free project at supabase.com and note the **project ref** (in the URL).
2. Link it and push the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push
   ```
3. Get a free LLM key (see PLAN.md §3; Groq is the default) and set function secrets:
   ```bash
   cp supabase/functions/.env.example supabase/functions/.env   # fill in values
   npx supabase secrets set --env-file supabase/functions/.env
   ```
   Set `STUDY_ACCESS_CODE` to the shared study code (quote it in dotenv files if it contains a `#`). Set
   `OPENAI_API_KEY` to enable OpenAI. Both values belong only on the server. Optionally set `OPENAI_MODELS`
   (comma-separated) to choose which low-cost OpenAI models Settings offers (only `-mini` and `-nano` models are
   accepted); the first is the default (`gpt-5.4-mini`), also used when the primary provider hits a rate limit. GPT-5 and o-series
   models are called with `OPENAI_REASONING_EFFORT` (default `low`) instead of a temperature. Use one model for
   every participant so the model doesn't become a difference between them.
4. Deploy the functions:
   ```bash
   npx supabase functions deploy start-session
   npx supabase functions deploy reframe
   npx supabase functions deploy rewrite
   npx supabase functions deploy index-segments
   npx supabase functions deploy discover
   ```

### 2. Website on GitHub Pages
1. Push this folder to a GitHub repo (public repos get Pages for free; private repos need GitHub Pro, which the
   Student Developer Pack includes).
2. Repo **Settings → Pages → Source: GitHub Actions**.
3. Repo **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (Supabase → Project Settings → API; use the *anon/publishable* key, **never** the service role key).
4. In **Settings → Secrets and variables → Actions → Secrets**, add `OPENAI_API_KEY` and
   `SUPABASE_ACCESS_TOKEN` (a Supabase management token authorized to deploy to this project). Set `STUDY_ACCESS_CODE` in
   the Supabase project’s Edge Function secrets. Enter the exact code without surrounding quotes in the dashboard.
5. Push to `main` or run **Deploy site** from the Actions tab after changing secrets. The workflow syncs the OpenAI key
   to Supabase and deploys the study functions before publishing Pages. The site appears at `https://<user>.github.io/<repo>/`.

For local dev against the real backend, copy `web/.env.example` to `web/.env.local` and fill in the same two values.

### 3. Load data
Set these in your terminal first (never commit them):
```bash
export SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<key> ADMIN_TOKEN=<token>
```
Expert reframing examples (once, after `db push`):
```bash
node scripts/seed.mjs --examples
```
Video clips. Curate them in `data/segments.json` (rules in `data/README.md`), then re-run after each change:
```bash
node scripts/seed.mjs
```

## Running a formative study session
Participants enter the shared access code alongside their alias. Supabase verifies it and issues a participant-specific
session valid for 12 hours. Restarting the study clears the token from the tab. Local Vite development without Supabase
uses simulated responses and skips the code. A production build needs a configured backend to admit participants.

Once admitted, open **Settings** in the header to select the API provider and model for this tab. Groq is the default.
With an OpenAI key configured, a Groq HTTP 429 automatically retries using the selected OpenAI fallback model.
Selecting OpenAI sends requests there directly, including rewrite suggestions.

Each participant goes through: **Welcome → Version A → Version B → comparison questions → Done.** Each version ends with a short usability page: the ten-item System Usability Scale (SUS, scored 0–100 when all ten are answered) and two optional one-line questions, where the version would be most useful and its biggest shortcoming. The comparison page asks everyone which part helped most (the written reframe, the AI conversation or the video stories) and adds a rating of the conversation for participants who used it. In the video version, “Show another video” (beside “Hide video stories”) swaps the storyline's moments for alternates from other videos, up to two per chapter, which the AI already judged a fit and timed the same way (event `storyline_swap`). Near the end of the conversation (after the AI's third reply, at the follow-up limit, or when the participant taps “Why these videos?”) the AI explains the storyline just above it: why these videos were suggested, how each moment relates to what the participant said, and what they could take from it, with a button to play each moment (reframe action `video_bridge`, stored in `followups` with kind `video_bridge`; events `video_bridge_request`, `video_bridge_watch`, `video_bridge_go`). After a swap it can explain the new videos. (The video-diary concept page is set aside: `SHOW_DIARY` in `web/src/lib/features.ts`.)
In each version they pick a situation card, write their thought, read the reframe (plus clips in the video
version), then pick thinking traps and rewrite the thought with AI feedback.

Milestone 3 additions (both versions; they follow the design requirements in the Milestone 2 report):
- **DR1/DR2** Before the response, participants choose the kind of help (*Feel heard first*, *Another perspective*,
  *A next step*) and the tone (*Gentle*, *Balanced*, *Direct*), saved in `entries.support`. If a key detail is missing,
  the AI asks up to two short questions with answers to pick from (skippable). The response is shown as an
  acknowledgment and another view; the concrete next step waits behind *I'm ready for a next step* unless they asked
  for one. A follow-up box lets them ask questions, add a thought, say it doesn't fit, or change the style.
- **DR3** Each video moment also says where the speaker's situation differs, and the video section can be hidden.
- **Storyline** (video version): instead of separate clip cards, one short timeline of up to three moments, possibly
  from different videos, played back to back: *Someone who felt the same* (a setback or low point matched to the
  participant's words), *What changed their view* (a turning point matched to the reframe's perspective) and *What
  helped* (coping or "where they are now", matched to the next step). Each clip's story arc (`scripts/arcs.py`) says
  which stage each transcript window is in (`supabase/functions/reframe/storyline.ts`).
  The choice is partly random, so the same situation doesn't always show the same speakers:
  - five candidates per chapter are drawn from its ten best-ranked clips, weighted by score;
  - the AI judges each one's fit;
  - one fitting moment per chapter is drawn with probability proportional to exp(score / 0.15). A clip 0.1 behind
    the best is drawn about half as often.
  `retrieval.storyline.draws` logs each chapter's options, their probabilities and the draw's entropy in bits.
  A second AI pass then times each moment:
  - it may start up to 20 s earlier, at the speaker's setup;
  - it ends where the speaker finishes the point, aiming at an even share of 3 minutes (about 55 s each for three
    moments);
  - each moment runs 20–100 s and stays inside its verified clip, except up to 15 s past the end to finish a sentence;
  - all moments together stay under 3 minutes.
  Clips keep a minute of transcript past their end for this (`shortlist.py lines`), so no moment stops mid-sentence.
  Short clips give short moments, so clips of 90 s or more get closest to 3 minutes.
  Every speaker change is marked, and each moment can be watched as the
  whole clip it came from. With fewer than two fitting moments the page falls back to the clip cards.
  `entries.segments_shown` records the moments (with `chapter`) and `entries.retrieval.storyline` the candidates.
- **Automatic video discovery** (`supabase/functions/discover`): when a storyline has a chapter with no fitting moment,
  `reframe` records a gap (situation card, concern category and fixed-list themes only, never the participant's
  words) and the `discover` function searches YouTube on its own: the AI writes three searches, the YouTube Data API
  (`YOUTUBE_API_KEY` secret) returns public, embeddable English videos that aren't age-restricted, and the AI queues
  the six most likely to hold someone's own story (advice and "how to" videos rarely do). At most 20 gaps are searched a day (300 of YouTube's 10,000 daily quota units each), and the same gap only
  once a day. YouTube offers no caption download for other people's videos through its API, so transcripts come from
  your machine: `python3 scripts/shortlist.py discovered` fetches them (or uses pasted ones) and sends them to the
  function, whose AI finds and screens the moments with the same judge as `shortlist.py` and labels their story arc.
  Review them at `#/videos` (Researcher panel → *New videos*): watch, adjust the times, **Approve** (the clip goes
  into `segments` as verified and is searchable from the next request) or **Reject**. Run
  `python3 scripts/shortlist.py pull` now and then to copy approved clips into `data/segments.json`. Nothing found
  automatically reaches participants without a researcher's approval.
- **Voice** (Milestone 2 future work): *Speak* buttons on the situation, thought and follow-up boxes turn speech into
  editable text (OpenAI `gpt-4o-mini-transcribe`). *Talk it through out loud* opens a live spoken conversation of up to
  two minutes about the thought (OpenAI Realtime, `gpt-realtime-mini`, over WebRTC). The `reframe` function only issues
  a short-lived key; audio goes from the browser to OpenAI and is never stored. Both need `OPENAI_API_KEY`; override
  the models with `OPENAI_REALTIME_MODEL`, `OPENAI_TRANSCRIBE_MODEL` and `OPENAI_REALTIME_VOICE`.
- **DR4** *Your data* in the header, the welcome page and the writing page explain what is sent where and what is
  stored. At the end, participants can download their reflections and choose whether anonymized versions may be quoted.
Counterbalance which version has the videos:

- A = with videos, B = text-only (the default when a link has no `order`): `https://<user>.github.io/<repo>/#/?order=video-first`
- A = text-only, B = with videos: `https://<user>.github.io/<repo>/#/?order=text-first`
- Or set it under "Researcher settings" on the welcome page.

The interview guide is in `study/interview_protocol.md`.

Data lives in Supabase → Table editor → export CSV:

| table | one row per |
|---|---|
| `participants` | participant (name, condition order) |
| `entries` | submitted thought (condition, round, situation card, emotion, belief/emotion *before*, reframe, expert examples used, clips shown) |
| `rewrites` | each attempt at rewriting the thought, with the traps they picked and the AI feedback |
| `followups` | each follow-up message after a reframe (question, added thought, change of style, "doesn't fit") and the AI reply |
| `video_gaps` | storyline chapter with no fitting clip (situation card, concern, missing chapters) and the YouTube searches written for it |
| `discovered_videos` / `video_candidates` | videos the discover function found, and the moments its AI proposed with their review status |
| `voice_sessions` | each live voice conversation ("Talk it through out loud"): style, length and the transcript of every finished turn (no audio) |
| `voice_tones` | tone of voice for every spoken input: loudness, pitch, pace and pauses measured in the browser, plus an AI label (calm, tense…) for Speak recordings and each voice-chat turn (shown on the page) with the participant's confirmation or correction; no audio. Passed to the AI as a soft hint |
| `feedback` | ratings after a result, incl. belief/emotion *after* and belief in their own rewrite (compare with `entries`) |
| `events` | interaction (clip played / skipped / not relevant / I relate / reported, example picked) |
| `study_responses` | end-of-session answers (`section` = `usability`: SUS answers, `sus_score`, `promising` and `shortcoming` for one version, with its `condition`; `comparison`, `video_diary`, or `sharing`: whether the participant agreed to be quoted, with the anonymized text they approved) |

Join on `participant_id` / `entry_id`.

## Safety notes
- A keyword screen routes possible crisis messages to helpline info instead of a reframe (`_shared/safety.ts`).
- Only `verified` clips are ever shown. Every clip shows its source, content note, and skip control. Storyline
  moments name their speaker, mark each change of speaker, and link to the whole clip, so a cut is never mistaken for
  one person's story.
- Video retrieval ranks verified clips by the participant's words, emotions and situation. Enhanced sessions also
  search for the specific concern and combine both rankings. The model sees one clip per source and returns up to two
  complementary matches with transcript evidence. Previously shown sources receive a penalty. The researcher-only
  review queue mines other transcript sources for coverage gaps. See [Checking video retrieval](data/README.md#checking-video-retrieval).
- The browser can only *insert* rows; it can't read anyone's entries. The public key could still be used to insert junk rows.
  That's acceptable for a short course study, but take the site down (disable Pages) after the study.

## Credits
- Expert reframes and thinking-trap labels: Sharma et al., "Cognitive Reframing of Negative Thoughts through
  Human-Language Model Interaction," ACL 2023. Cite this when you use `data/reframing_examples.json`.
- Thinking-trap explainer, before/after belief ratings, "I relate"/report controls, reflection tips, and the
  navy/teal look come from our earlier Cognitive-Reframing prototype.

## License
The code is released under the [MIT License](LICENSE). Third-party material keeps its own terms: the expert reframes in
`data/reframing_examples.json` come from Sharma et al. (ACL 2023), and the video clips are YouTube links and timestamps
whose videos belong to their creators; transcripts are not included in the repository.
