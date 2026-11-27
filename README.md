# Second Perspective

*Another way to see a hard moment.*

Report title: **Beyond Text: Experience-Grounded Cognitive Reframing with Real-Life Video Narratives**

A course research prototype (HCI, Milestone 2). Participants describe a situation and a negative thought. The site
returns an AI-generated reframe, and in the *video* condition also 1–2 timestamped real-life YouTube clips with an
explanation of why each was chosen.

```
GitHub Pages (static React site)
   │  supabase-js (public anon key)
   ▼
Supabase
   ├─ Postgres: participants, entries, feedback, events, segments (+ pgvector)
   └─ Edge Functions
        ├─ reframe         → safety check → LLM reframe → gte-small embedding → match_segments → LLM "why this story"
        └─ index-segments  → embeds curated clips (researchers only)
   │  OpenAI-compatible HTTPS
   ▼
Open-source LLM host (Groq by default; swappable via 3 secrets)
```

## Repository layout

```
web/                      React + Vite + TypeScript site (deployed to GitHub Pages)
  src/pages/              Welcome → Write → Result (×2 versions) → Compare → Diary → Done
  src/components/         ReframeCard, StoryCard, RatingScale, CrisisNotice, Layout
  src/lib/                supabase client, api calls, session storage, mock mode
  src/scenarios.ts        hypothetical example situations for participants
supabase/
  migrations/             database schema + RLS + vector search function
  functions/reframe/      main pipeline
  functions/index-segments/  embeds curated clips
  functions/_shared/      LLM client, prompts, safety screen, embeddings, CORS
data/
  segments.json           the curated clip collection (source of truth)
  README.md               curation rules and workflow
scripts/
  fetch_transcript.py     find and excerpt clips from YouTube transcripts
  seed_segments.mjs       upload segments.json to Supabase + compute embeddings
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
4. Deploy the functions:
   ```bash
   npx supabase functions deploy reframe
   npx supabase functions deploy index-segments
   ```

### 2. Website on GitHub Pages
1. Push this folder to a GitHub repo (public repos get Pages for free; private repos need GitHub Pro, which the
   Student Developer Pack includes).
2. Repo **Settings → Pages → Source: GitHub Actions**.
3. Repo **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (Supabase → Project Settings → API; use the *anon/publishable* key, **never** the service role key).
4. Push to `main`. The site appears at `https://<user>.github.io/<repo>/`.

For local dev against the real backend, copy `web/.env.example` to `web/.env.local` and fill in the same two values.

### 3. Load video clips
Curate clips in `data/segments.json` (rules in `data/README.md`), then:
```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<key> ADMIN_TOKEN=<token> node scripts/seed_segments.mjs
```

## Running a formative study session
Each participant goes through: **Welcome → Version A → Version B → comparison questions → video-diary concept → Done.**
Counterbalance which version has the videos:

- A = text-only, B = with videos: `https://<user>.github.io/<repo>/#/?order=text-first`
- A = with videos, B = text-only: `https://<user>.github.io/<repo>/#/?order=video-first`
- Or set it under "Researcher settings" on the welcome page.

The interview guide is in `study/interview_protocol.md`.

Data lives in Supabase → Table editor → export CSV:

| table | one row per |
|---|---|
| `participants` | participant (name, condition order) |
| `entries` | submitted thought (condition, round, reframe, clips shown) |
| `feedback` | ratings after a result |
| `events` | interaction (clip played / skipped / not relevant, example picked) |
| `study_responses` | end-of-session answers (`section` = `comparison` or `video_diary`, `answers` JSON) |

Join on `participant_id` / `entry_id`.

## Safety notes
- A keyword screen routes possible crisis messages to helpline info instead of a reframe (`_shared/safety.ts`).
- Only `verified` clips are ever shown. Every clip shows its source, content note, and skip control.
- The browser can only *insert* rows; it can't read anyone's entries. The public key could still be used to insert junk rows.
  That's acceptable for a short course study, but take the site down (disable Pages) after the study.
