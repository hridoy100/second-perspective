-- Transcript corpus for RAG: whole video transcripts, cut into ~1-minute chunks with embeddings.
-- Researchers search it to find story moments (scripts/shortlist.py mine). Participants never see chunks
-- directly: a moment only reaches them after it's approved into `segments` and marked verified.

create table public.videos (
  video_id    text primary key,
  channel     text not null default '',
  title       text not null default '',
  added_at    timestamptz not null default now()
);

create table public.transcript_chunks (
  id             bigint generated always as identity primary key,
  video_id       text not null references public.videos(video_id) on delete cascade,
  start_seconds  int  not null check (start_seconds >= 0),
  end_seconds    int  not null check (end_seconds > start_seconds),
  text           text not null,
  embedding      extensions.vector(384),        -- gte-small, computed by the index-segments function
  unique (video_id, start_seconds)
);

create index transcript_chunks_embedding_idx on public.transcript_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

alter table public.videos enable row level security;
alter table public.transcript_chunks enable row level security;
-- No policies: only the service role (scripts and edge functions) can read or write.

create or replace function public.match_transcript_chunks(
  query_embedding extensions.vector(384),
  match_count int default 20
)
returns table (
  id bigint, video_id text, channel text, title text,
  start_seconds int, end_seconds int, text text, similarity float
)
language sql stable
set search_path = public, extensions
as $$
  select c.id, c.video_id, v.channel, v.title, c.start_seconds, c.end_seconds, c.text,
         1 - (c.embedding <=> query_embedding) as similarity
  from public.transcript_chunks c
  join public.videos v using (video_id)
  where c.embedding is not null
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

revoke execute on function public.match_transcript_chunks from public, anon, authenticated;

-- Runtime retrieval now also returns the speaker's own words, so "Why this story?" can refer to them.
drop function public.match_segments(extensions.vector, int);
create function public.match_segments(
  query_embedding extensions.vector(384),
  match_count int default 5
)
returns table (
  id text, video_id text, channel text, title text,
  start_seconds int, end_seconds int,
  speaker_context text, challenge text, how_they_coped text, summary text,
  themes text[], thinking_traps text[], content_warnings text[], transcript_excerpt text,
  similarity float
)
language sql stable
set search_path = public, extensions
as $$
  select s.id, s.video_id, s.channel, s.title, s.start_seconds, s.end_seconds,
         s.speaker_context, s.challenge, s.how_they_coped, s.summary,
         s.themes, s.thinking_traps, s.content_warnings, s.transcript_excerpt,
         1 - (s.embedding <=> query_embedding) as similarity
  from public.segments s
  where s.verified and s.embedding is not null
  order by s.embedding <=> query_embedding
  limit match_count;
$$;

revoke execute on function public.match_segments from public, anon, authenticated;
