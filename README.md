# Second Perspective

*Another way to see a hard moment.*

Report title: **Beyond Text: Experience-Grounded Cognitive Reframing with Real-Life Video Narratives**

A course research prototype (HCI, Milestone 2). Participants pick an everyday situation (or describe their own),
then write the negative thought it brings up. The site returns an AI-generated reframe,
and in the *video* condition also 1–2 timestamped real-life YouTube clips with an explanation of why each was chosen.
Participants then spot the thinking traps and rewrite the thought in their own words, with AI feedback.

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
  src/pages/              Welcome → Write → Result (×2 versions) → Compare → Done   (Diary: set aside, see lib/features.ts)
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
   accepted); the first is the default. GPT-5 and o-series
   models are called with `OPENAI_REASONING_EFFORT` (default `low`) instead of a temperature. Use one model for
   every participant so the model doesn't become a difference between them.
4. Deploy the functions:
   ```bash
   npx supabase functions deploy start-session
   npx supabase functions deploy reframe
   npx supabase functions deploy rewrite
   npx supabase functions deploy index-segments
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

Each participant goes through: **Welcome → Version A → Version B → comparison questions → Done.** (The video-diary concept page is set aside: `SHOW_DIARY` in `web/src/lib/features.ts`.)
In each version they pick a situation card, write their thought, read the reframe (plus clips in the video
version), then pick thinking traps and rewrite the thought with AI feedback.
Counterbalance which version has the videos:

- A = text-only, B = with videos: `https://<user>.github.io/<repo>/#/?order=text-first`
- A = with videos, B = text-only: `https://<user>.github.io/<repo>/#/?order=video-first`
- Or set it under "Researcher settings" on the welcome page.

The interview guide is in `study/interview_protocol.md`.

Data lives in Supabase → Table editor → export CSV:

| table | one row per |
|---|---|
| `participants` | participant (name, condition order) |
| `entries` | submitted thought (condition, round, situation card, emotion, belief/emotion *before*, reframe, expert examples used, clips shown) |
| `rewrites` | each attempt at rewriting the thought, with the traps they picked and the AI feedback |
| `feedback` | ratings after a result, incl. belief/emotion *after* and belief in their own rewrite (compare with `entries`) |
| `events` | interaction (clip played / skipped / not relevant / I relate / reported, example picked) |
| `study_responses` | end-of-session answers (`section` = `comparison` or `video_diary`, `answers` JSON) |

Join on `participant_id` / `entry_id`.

## Safety notes
- A keyword screen routes possible crisis messages to helpline info instead of a reframe (`_shared/safety.ts`).
- Only `verified` clips are ever shown. Every clip shows its source, content note, and skip control.
- Clip ranking: each verified clip's transcript is cut into 15–25 s windows (`segment_windows`, built by `scripts/seed.mjs`). 55% is how closely the clip's best windows match the participant's own words, 30% the best window for each rated emotion weighted by its severity, 15% the whole clip's match to the situation. The best window is passed to the AI so the highlighted moments start where the speaker says something closest to the thought. At most two clips per video reach the AI, so different people's stories come first, and clips a participant has already seen are ranked lower (`reframe/index.ts`, logged in `entries.retrieval`).
  The transcript corpus is for researchers only; participants never see unreviewed moments.
- The browser can only *insert* rows; it can't read anyone's entries. The public key could still be used to insert junk rows.
  That's acceptable for a short course study, but take the site down (disable Pages) after the study.

## Credits
- Expert reframes and thinking-trap labels: Sharma et al., "Cognitive Reframing of Negative Thoughts through
  Human-Language Model Interaction," ACL 2023. Cite this when you use `data/reframing_examples.json`.
- Thinking-trap explainer, before/after belief ratings, "I relate"/report controls, reflection tips, and the
  navy/teal look come from our earlier Cognitive-Reframing prototype.
