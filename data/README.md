# Curating video segments

`segments.json` is the source of truth for the clip collection. Edit it here, then push it to Supabase with
`node scripts/seed.mjs`. Only rows with `"verified": true` are ever shown to participants.

## Inclusion rules
- The speaker describes a **personal, everyday challenge** and **how they dealt with it or how their view changed**.
- Non-graphic: no detailed violence, abuse, self-harm, or drug use. When in doubt, leave it out (SWU especially).
- 30–120 seconds, and makes sense without the rest of the video.
- The video allows embedding. `seed.mjs` checks this and keeps clips from videos that block embedding hidden, even
  when they are marked verified.

## Fields
| field | notes |
|---|---|
| `id` | unique, e.g. `swu_abc123_412` (channel_videoid_start) |
| `start_seconds` / `end_seconds` | verified by watching, not guessed from the transcript |
| `themes` | from the theme list below (add new ones if needed, keep them consistent) |
| `thinking_traps` | which unhelpful thought pattern the speaker *had* (Sharma et al. labels) |
| `content_warnings` | e.g. `"mentions job loss"`, `"strong language"`, or empty |
| `verified` | set `true` only after both teammates agree it's suitable |
| `review_note` | optional note for the person checking the clip (not uploaded) |

## Themes (initial)
rejection · failure/setbacks · academic pressure · career uncertainty / job loss · comparison / imposter feelings ·
loneliness · breakups · procrastination / self-discipline · family expectations · starting over

## Thinking traps (Sharma et al., 2023)
all-or-nothing thinking · overgeneralizing · labeling · fortune telling · mind reading · emotional reasoning ·
should statements · personalizing · disqualifying the positive · catastrophizing · comparing and despairing ·
blaming · negative feeling or emotion

## Transcript RAG and automatic shortlist (recommended)
`scripts/shortlist.py` finds candidate moments for you, so people only watch and approve. Nothing it finds is shown
to participants until it's in `segments.json` with `"verified": true`.

1. **Find videos:** `python3 scripts/shortlist.py search --scenario layoff` searches the proposal's channels, and the
   AI keeps the 12 titles most likely to contain a personal story. The list is `data/shortlist/videos.tsv`; delete
   lines you don't want, or add your own video ids or links (one per line).
2. **Get transcripts:** `python3 scripts/shortlist.py fetch` (slow on purpose, 5 s apart). If YouTube blocks the
   download, it lists the videos to copy by hand: open the video, click **…more → Show transcript**, select all of
   the transcript text, copy it, and save it as `data/transcripts/pasted/VIDEO_ID.txt`.
3. **Build the corpus:** `python3 scripts/shortlist.py index` uploads every local transcript to Supabase
   (`transcript_chunks`, 60-second chunks that overlap by 30 s) and embeds them with gte-small. Run it again after
   adding transcripts; existing chunks are kept.
4. **Search it (RAG):** `python3 scripts/shortlist.py mine --scenario layoff` searches the corpus by meaning with
   first-person story queries ("I got fired from my job and felt like a failure"…), widens the best matches to
   ~2.5-minute windows, and the AI judges each one: is it a personal story, where does it start and end, is it safe.
   Use `--query "I failed my driving test"` for your own searches. Results are cached.
   (`scan` is the older keyword-based version of this step and works without the corpus.)
5. **Review:** `python3 scripts/shortlist.py report` writes `data/shortlist/shortlist.md`: candidates by situation,
   best first, each with a link that opens at the start time.
6. **Approve:** after watching, `python3 scripts/shortlist.py approve CANDIDATE_ID ...` copies them into
   `segments.json` as drafts. Then continue from step 4 below (second teammate checks and sets `verified`).

**With a YouTube Data API key** (`YOUTUBE_API_KEY` in `supabase/functions/.env`), `search` uses the official API
(only embeddable, English, safe-search results; about 100 searches a day on the free quota) instead of reading the
results page, and `python3 scripts/shortlist.py check` reports any clip whose video is no longer public, embeddable or
suitable for all ages. `seed.mjs` uses the same check when the key is in its environment. The API can't download
other people's transcripts, so those still come from `fetch`, pasting, or FineVideo below.

**FineVideo** (Hugging Face, ~43,700 Creative Commons YouTube videos with time-coded transcripts): after accepting
its terms on huggingface.co and adding `HF_TOKEN`, `python3 scripts/finevideo.py scan --files 40` (or `--all`)
reads only the transcript/metadata column of N data files (about 1 MB each, no videos; cached per file in
`data/finevideo/`, which is git-ignored), `report` writes `data/finevideo/report.md` (categories and candidates per
situation), and `import` copies the best candidates' transcripts into `data/transcripts/` (skipping videos the YouTube
API says can't be shown). Then run `index` and `mine` as usual. Only about 4% of FineVideo is told in the first
person, so candidates must use first-person wording and the situation's topic words; FineVideo's own story-friendly
categories (Mental Health Tips, Storytime, vlogs, talks, interviews) get a lower bar, and categories that only ever
gave false matches (cars, sports, games, beauty, recipes) are skipped.

The scripts get the Supabase service key from the Supabase CLI (`npx supabase login` once), or from
`SUPABASE_SERVICE_ROLE_KEY`. The free AI tier allows roughly 1,000 judge calls a day.

At runtime, Version B retrieves only verified segments; their embedding and the "Why this story?" explanation both
use the transcript excerpt, so the explanation can refer to what the speaker actually said.

## Story arcs (clip player)
`SHORTLIST_LLM=openai python3 scripts/arcs.py` labels each verified clip's story stages (setback, low point, turning
point, coping, where they are now, or advice) and the emotional tone of every transcript line, and saves them as
`arc` in `segments.json` (`--all` also labels drafts, `--redo ID` relabels one). Review them with
`python3 scripts/arcs.py --show [ID]`, then run the seed. The player draws the stages as a coloured strip and the tone
as a line above the progress bar, with "You are here" at the speaker's lowest moment. Stages shorter than 6 s are
merged into their neighbour.

## Longer clips (storyline length)
A storyline aims at about 3 minutes, roughly 55 s from each of three clips, and a moment can't be longer than its clip.
`SHORTLIST_LLM=openai python3 scripts/widen.py` drafts longer bounds for verified clips under 75 s (`--under 90` for
another length, `--redo ID` to draft a clip again).

The AI reads 90 s of transcript on each side of the clip and keeps the story whole:
- it starts where the speaker begins the story, and ends where they finish it, timed by the exact words;
- it stops before ads, an interviewer's next question, a new topic, another clip from the same video, or graphic detail;
- it leaves alone clips where nothing around them adds to the story, and changes of under 10 s.

Drafts change nothing in `segments.json`. They go to `data/shortlist/longer_clips.md`, with a link that opens at the
drafted start, what the extra time adds, and any sensitive words. To use a draft:
1. Watch the new range.
2. Run `python3 scripts/widen.py apply CLIP_ID ...`. This sets the new bounds (the id stays the same), refreshes the
   transcript fields and summary, notes the change in `review_note` and removes the arc.
3. Relabel the arcs (`arcs.py`).
4. Run the seed.

## Narrative analysis (researchers)
Open `#/analysis` on the study site (also linked from the researcher settings on the start page and the Researcher
panel) and enter the `ADMIN_TOKEN`. The `analysis` edge function codes every original thought and final rewrite for
permanence, self-blame and agency (0-3, one text at a time, blind to version and to original vs rewrite), counts
absolute words, and stores the codes in `narrative_codes`. The page shows one line per thought from original to
rewrite, text and video side by side, plus belief and thinking-trap changes, and exports a CSV. Hand-code a sample
before reporting the AI codes.

## Manual workflow (≈10 min per clip)
1. Find a candidate moment while watching (or search the transcript: `python3 scripts/fetch_transcript.py <id> --grep rejected`).
2. `python3 scripts/fetch_transcript.py <video_id> --start 412 --end 498` prints the excerpt.
3. Add the entry to `segments.json` and fill in all fields.
4. Second teammate watches it and flips `verified` to `true`.
5. `node scripts/seed.mjs` uploads the clips and computes their embeddings.

## Checking video retrieval

From the repository root, run `node --env-file=web/.env.local --env-file=supabase/functions/.env scripts/video-retrieval.mjs replay`
to replay six synthetic layoff drafts through the deployed video selector. Each draft uses the enhanced group and
empty viewing history. The command prints the first source, its timestamp and supporting quote. Replay creates no study entries.

Use the same command with `review` to read the timestamped research queue. It updates from the newest 100 video entries
recorded by the concern-based retriever. A missing supported match flags a gap immediately. A first source recurring
in at least three runs, across two classified concerns and at least half of that scenario's runs, flags a concentration.
For each gap, the database retrieves up to three previously unverified source videos from the full transcript corpus,
one indexed passage per source. These are leads for the existing clip review process. Older logs lack the concern labels
and query vectors for this comparison.
