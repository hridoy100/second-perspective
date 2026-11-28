-- Second Perspective: initial schema
-- Participants type only a name (no auth). The browser uses the public anon key, so RLS
-- lets anon INSERT into participant-facing tables and never SELECT. Researchers read the data
-- in the Supabase dashboard (Table editor → export CSV).

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Participants
-- ---------------------------------------------------------------------------
create table public.participants (
  id          uuid primary key,              -- generated in the browser
  name        text not null check (char_length(name) between 1 and 100),
  condition_order text check (condition_order in ('text-first', 'video-first')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Curated video segments (filled from data/segments.json by scripts/seed.mjs)
-- ---------------------------------------------------------------------------
create table public.segments (
  id                 text primary key,
  video_id           text not null,
  channel            text not null,
  title              text not null,
  start_seconds      int  not null check (start_seconds >= 0),
  end_seconds        int  not null check (end_seconds > start_seconds),
  speaker_context    text,
  challenge          text not null,
  how_they_coped     text,
  summary            text not null,
  themes             text[] not null default '{}',
  thinking_traps     text[] not null default '{}',
  content_warnings   text[] not null default '{}',
  transcript_excerpt text,
  verified           boolean not null default false,
  embedding          extensions.vector(384),   -- gte-small, computed by the index-segments function
  updated_at         timestamptz not null default now()
);

create index segments_embedding_idx on public.segments
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Expert reframing examples (Sharma et al., ACL 2023 dataset; from data/reframing_examples.json)
-- The most similar ones are given to the LLM as reference reframes.
-- ---------------------------------------------------------------------------
create table public.reframing_examples (
  id              int primary key,
  situation       text not null,
  thought         text not null,
  reframes        text[] not null,
  thinking_traps  text[] not null default '{}',
  embedding       extensions.vector(384)
);

create index reframing_examples_embedding_idx on public.reframing_examples
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Entries: one row per submitted thought (written by the `reframe` edge function)
-- ---------------------------------------------------------------------------
create table public.entries (
  id               uuid primary key default gen_random_uuid(),
  participant_id   uuid references public.participants(id) on delete cascade,
  condition        text not null check (condition in ('text', 'video')),
  round            smallint,        -- 1 = Version A, 2 = Version B, in the participant's session
  situation        text not null,
  thought          text not null,
  emotion          text,            -- participant's own word, e.g. "anxious"
  belief_before    smallint check (belief_before between 1 and 10),   -- belief in the thought before
  emotion_before   smallint check (emotion_before between 1 and 10),  -- emotion intensity before
  analysis         jsonb,           -- themes, thinking traps, summary from the LLM
  reframe          text,
  examples_used    int[],           -- reframing_examples ids given to the LLM as references
  segments_shown   jsonb,           -- [{id, similarity, why}]
  crisis_flagged   boolean not null default false,
  model            text,
  latency_ms       int,
  error            text,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Feedback: ratings after seeing a result
-- ---------------------------------------------------------------------------
create table public.feedback (
  id              uuid primary key default gen_random_uuid(),
  entry_id        uuid references public.entries(id) on delete cascade,
  participant_id  uuid references public.participants(id) on delete cascade,
  relevance       int check (relevance between 1 and 7),
  helpfulness     int check (helpfulness between 1 and 7),
  trust           int check (trust between 1 and 7),
  ease            int check (ease between 1 and 7),
  belief_after    smallint check (belief_after between 1 and 10),   -- compare with entries.belief_before
  emotion_after   smallint check (emotion_after between 1 and 10),  -- compare with entries.emotion_before
  comment        text check (char_length(comment) <= 4000),
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Events: interaction log (clip opened, skipped, marked not relevant, ...)
-- ---------------------------------------------------------------------------
create table public.events (
  id              bigint generated always as identity primary key,
  participant_id  uuid references public.participants(id) on delete cascade,
  entry_id        uuid references public.entries(id) on delete cascade,
  type            text not null check (char_length(type) <= 50),
  payload         jsonb,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Study responses: end-of-session questionnaires (comparison, video-diary concept)
-- ---------------------------------------------------------------------------
create table public.study_responses (
  id              uuid primary key default gen_random_uuid(),
  participant_id  uuid references public.participants(id) on delete cascade,
  section         text not null check (section in ('comparison', 'video_diary')),
  answers         jsonb not null,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.participants enable row level security;
alter table public.segments     enable row level security;
alter table public.entries      enable row level security;
alter table public.feedback     enable row level security;
alter table public.events       enable row level security;
alter table public.study_responses enable row level security;
alter table public.reframing_examples enable row level security;

-- Browser (anon) may only insert into these four; no reads.
create policy "anon insert participants" on public.participants for insert to anon with check (true);
create policy "anon insert feedback"     on public.feedback     for insert to anon with check (true);
create policy "anon insert events"       on public.events       for insert to anon with check (true);
create policy "anon insert responses"    on public.study_responses for insert to anon with check (true);
-- entries, segments, reframing_examples: no anon policies → only the edge functions (service role) touch them.

-- ---------------------------------------------------------------------------
-- Vector search used by the reframe function
-- ---------------------------------------------------------------------------
create or replace function public.match_segments(
  query_embedding extensions.vector(384),
  match_count int default 5
)
returns table (
  id text, video_id text, channel text, title text,
  start_seconds int, end_seconds int,
  speaker_context text, challenge text, how_they_coped text, summary text,
  themes text[], thinking_traps text[], content_warnings text[],
  similarity float
)
language sql stable
set search_path = public, extensions
as $$
  select s.id, s.video_id, s.channel, s.title, s.start_seconds, s.end_seconds,
         s.speaker_context, s.challenge, s.how_they_coped, s.summary,
         s.themes, s.thinking_traps, s.content_warnings,
         1 - (s.embedding <=> query_embedding) as similarity
  from public.segments s
  where s.verified and s.embedding is not null
  order by s.embedding <=> query_embedding
  limit match_count;
$$;

revoke execute on function public.match_segments from public, anon, authenticated;

create or replace function public.match_reframing_examples(
  query_embedding extensions.vector(384),
  match_count int default 3
)
returns table (id int, situation text, thought text, reframes text[], thinking_traps text[], similarity float)
language sql stable
set search_path = public, extensions
as $$
  select e.id, e.situation, e.thought, e.reframes, e.thinking_traps,
         1 - (e.embedding <=> query_embedding) as similarity
  from public.reframing_examples e
  where e.embedding is not null
  order by e.embedding <=> query_embedding
  limit match_count;
$$;

revoke execute on function public.match_reframing_examples from public, anon, authenticated;
