# Second Perspective: Milestone 2 Plan

**Focus: Milestone 2 only.** Run 3–4 formative interviews in which participants use a live website that
shows (1) text-only reframing and (2) reframing + real-life video clips. M3 work (full usability study, video
diary) is out of scope until M2 is submitted.

## 1. Decisions

| Area | Choice | Why |
|---|---|---|
| Hosting (site) | **GitHub Pages**, auto-deployed by GitHub Actions | Free and simple; static React build |
| Data | **Supabase** Postgres (free tier) | Stores participants, entries, ratings, interaction events |
| Backend logic | **Supabase Edge Functions** | GitHub Pages can't run server code, and the LLM key must stay secret |
| Identity | Participant types **their name only** (no sign-in) | Fast sessions; researcher sets condition by link |
| LLM | **Open-source model via a free hosted API** (Groq default) | No GPU needed; swap provider with 3 secrets |
| Embeddings | **gte-small, built into Supabase Edge Runtime** + pgvector | Free, no extra API, runs next to the data |
| Video | YouTube embed with start/end timestamps | No downloading or redistribution |

## 2. M2 deliverables
1. **Interview plan:** `study/interview_protocol.md` (draft written; review and adjust)
2. **Working website** used in the interviews (built; needs Supabase + LLM key + clips)
3. **Small collection of real-life video clips:** 20–30 verified clips in `data/segments.json`
4. **Design requirements** from qualitative coding of the interviews
5. **Updated system design** (architecture diagram in README + changes the interviews motivate)

## 3. Where to run the open-source model (free / student)

The `reframe` function talks to any **OpenAI-compatible** endpoint, so each option below is just three secrets
(`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`). A 4-person interview study makes maybe 50–150 requests in total, so
every free tier below is enough. Free-tier limits change often, so check each provider's current limits page when signing up.

| Option | Cost | Models (examples) | Notes |
|---|---|---|---|
| **Groq** (recommended) | Free tier, no card | GPT-OSS 20B/120B, Qwen3 (the Llama models have been retired) | Very fast (often < 2 s), which matters for a live interview. Per-minute/day rate limits are generous for our scale. Get a key at console.groq.com and pick a current model from its models page. |
| **OpenRouter** `:free` models | Free (daily request cap; higher after a one-time $10 top-up) | Llama, Qwen, Mistral, DeepSeek, Gemma | One key, many models. Good fallback if Groq is down. Free models can be slower or queued. |
| **GitHub Models** | Free with a GitHub account. The Student Developer Pack (free Copilot Pro) raises the limits. | Llama, Mistral, Phi, DeepSeek, others | Uses a GitHub personal access token with the `models` scope. Fits nicely since we're already on GitHub. Low daily caps on the free tier. |
| **Cloudflare Workers AI** | Free daily allocation | Llama, Mistral, Qwen, Gemma | OpenAI-compatible endpoint. Needs a Cloudflare account ID in the URL. |
| **Azure for Students** | $100 credit, no card | Llama / Mistral / Phi via Azure AI Foundry serverless | More setup. Useful if you want "real cloud" deployment or the others hit limits. |
| University HPC / lab GPU | Free | Anything (Ollama / vLLM) | Usually not reachable from the public internet, so it's hard to use from a hosted site. Fine for offline experiments. |

**Avoid for the live study:** Hugging Face free Spaces (CPU only, too slow for an LLM), Google Colab + ngrok
(sessions time out mid-interview), running Ollama on a laptop behind a tunnel (works, but fragile).

**Recommendation:** Groq as primary with `openai/gpt-oss-120b` (open-weight, Apache 2.0). Keep an OpenRouter or GitHub Models key ready as a
backup: switching is one `supabase secrets set` command.

## 4. Schedule (compressed: about 1.5 weeks; map to the real due date)

| Days | Raihanul / Meheraj split (suggested) |
|---|---|
| **Day 1** | A: create Supabase project, `db push`, get Groq key, deploy functions. B: create GitHub repo, enable Pages, set variables, confirm the site loads. **Both:** run one end-to-end test entry. |
| **Day 1–4** | **Both:** curate clips, ~10–15 each, in parallel by theme (see `data/README.md`). The other person verifies each clip. Seed and test retrieval with the 6 example scenarios. Every scenario should get at least one sensible clip. |
| **Day 3** | Prompt check: run 10 thoughts, judge reframes (empathic / specific / actionable / non-clinical) and "why this story" accuracy; tweak `_shared/prompts.ts`. Test crisis phrases → helpline screen. |
| **Day 4** | Pilot interview with a classmate; fix bugs and confusing UI; finalize protocol. |
| **Day 5–7** | Run 3–4 interviews. Write notes the same day. |
| **Day 8–9** | Affinity diagram → codebook → themes → design requirements; write the M2 report. |

Critical path: **clip curation.** Retrieval is only as good as the collection, so start it on Day 1.

## 5. Pre-interview checklist
- [ ] Both condition links work on a phone and a laptop
- [ ] Each of the 6 example scenarios returns a reframe in < 15 s and (video) at least one relevant clip
- [ ] All shown clips are `verified`, embeddable, non-graphic, 30–120 s, and have correct timestamps
- [ ] Crisis phrases show the helpline screen
- [ ] Entries, feedback, and events appear in Supabase tables
- [ ] Backup LLM key ready

## 6. Risks
| Risk | Mitigation |
|---|---|
| Free LLM tier rate-limited during a session | Function retries once on 429; backup provider key; space out sessions |
| Weak clip matches | Curate by the themes used in the example scenarios first; the LLM may return no clip rather than a bad one |
| Distressing clip content | Strict inclusion rules, two-person verification, content notes, skip control |
| Video owner disables embedding | Check embed during verification; "Open on YouTube" link as fallback |
| Junk inserts via public key | Insert-only RLS; take the site down after the study |

## 7. After M2 (not now)
Refine UI from the design requirements → 3–6 participant usability study (M3) → optional video-diary input.
