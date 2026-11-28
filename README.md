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
   ├─ Postgres: participants, entries, feedback, events, study_responses, segments, reframing_examples (+ pgvector)
   └─ Edge Functions
        ├─ reframe         → safety check → gte-small embedding → similar expert reframes → LLM reframe
        │                    → (video) match_segments → LLM "why this story"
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
  functions/index-segments/  embeds curated clips and expert examples (batched)
  functions/_shared/      LLM client, prompts, safety screen, embeddings, CORS
data/
  segments.json           the curated clip collection (source of truth)
  reframing_examples.json 300 situations/thoughts with 600 expert reframes (Sharma et al., ACL 2023)
  README.md               curation rules and workflow
scripts/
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
| `entries` | submitted thought (condition, round, emotion, belief/emotion *before*, reframe, expert examples used, clips shown) |
| `feedback` | ratings after a result, incl. belief/emotion *after* (compare with `entries`) |
| `events` | interaction (clip played / skipped / not relevant / I relate / reported, example picked) |
| `study_responses` | end-of-session answers (`section` = `comparison` or `video_diary`, `answers` JSON) |

Join on `participant_id` / `entry_id`.

## Safety notes
- A keyword screen routes possible crisis messages to helpline info instead of a reframe (`_shared/safety.ts`).
- Only `verified` clips are ever shown. Every clip shows its source, content note, and skip control.
- The browser can only *insert* rows; it can't read anyone's entries. The public key could still be used to insert junk rows.
  That's acceptable for a short course study, but take the site down (disable Pages) after the study.

## Credits
- Expert reframes and thinking-trap labels: Sharma et al., "Cognitive Reframing of Negative Thoughts through
  Human-Language Model Interaction," ACL 2023. Cite this when you use `data/reframing_examples.json`.
- Thinking-trap explainer, before/after belief ratings, "I relate"/report controls, reflection tips, and the
  navy/teal look come from our earlier Cognitive-Reframing prototype.
