# Curating video segments

`segments.json` is the source of truth for the clip collection. Edit it here, then push it to Supabase with
`node scripts/seed_segments.mjs`. Only rows with `"verified": true` are ever shown to participants.

## Inclusion rules
- The speaker describes a **personal, everyday challenge** and **how they dealt with it or how their view changed**.
- Non-graphic: no detailed violence, abuse, self-harm, or drug use. When in doubt, leave it out (SWU especially).
- 30–120 seconds, and makes sense without the rest of the video.
- The video allows embedding (check by watching it via the site, or "Share → Embed" on YouTube).

## Fields
| field | notes |
|---|---|
| `id` | unique, e.g. `swu_abc123_412` (channel_videoid_start) |
| `start_seconds` / `end_seconds` | verified by watching, not guessed from the transcript |
| `themes` | from the theme list below (add new ones if needed, keep them consistent) |
| `thinking_traps` | which unhelpful thought pattern the speaker *had* (Sharma et al. labels) |
| `content_warnings` | e.g. `"mentions job loss"`, `"strong language"`, or empty |
| `verified` | set `true` only after both teammates agree it's suitable |

## Themes (initial)
rejection · failure/setbacks · academic pressure · career uncertainty / job loss · comparison / imposter feelings ·
loneliness · breakups · procrastination / self-discipline · family expectations · starting over

## Thinking traps (Sharma et al., 2023)
all-or-nothing thinking · overgeneralizing · labeling · fortune telling · mind reading · emotional reasoning ·
should statements · personalizing · disqualifying the positive · catastrophizing · comparing and despairing ·
blaming · negative feeling or emotion

## Workflow (≈10 min per clip)
1. Find a candidate moment while watching (or search the transcript: `python3 scripts/fetch_transcript.py <id> --grep rejected`).
2. `python3 scripts/fetch_transcript.py <video_id> --start 412 --end 498` prints the excerpt.
3. Add the entry to `segments.json` and fill in all fields.
4. Second teammate watches it and flips `verified` to `true`.
5. `node scripts/seed_segments.mjs` uploads the clips and computes their embeddings.
