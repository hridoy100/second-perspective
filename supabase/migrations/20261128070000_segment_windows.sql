-- Transcript windows for verified clips: each clip's timestamped lines cut into short overlapping windows
-- (about 15-25 s), each with its own embedding. Retrieval compares the participant's own words with these
-- windows, so clips are chosen by what the speaker actually says at some moment, not by one summary of the
-- whole clip (which made every layoff clip look alike). Built by scripts/seed.mjs, embedded by index-segments.

create table public.segment_windows (
  id             text primary key,                     -- "<segment id>@<start>-<end>"
  segment_id     text not null references public.segments(id) on delete cascade,
  start_seconds  int  not null check (start_seconds >= 0),
  end_seconds    int  not null check (end_seconds > start_seconds),
  text           text not null,
  embedding      extensions.vector(384)                -- gte-small, same model as the query
);

create index segment_windows_segment_idx on public.segment_windows (segment_id);

alter table public.segment_windows enable row level security;
-- No policies: only the service role (scripts and edge functions) can read or write.

-- Similarity of one query to every window of every verified clip (a few hundred rows at most).
create or replace function public.match_segment_windows(query_embedding extensions.vector(384))
returns table (segment_id text, start_seconds int, end_seconds int, text text, similarity float)
language sql stable
set search_path = public, extensions
as $$
  select w.segment_id, w.start_seconds, w.end_seconds, w.text,
         1 - (w.embedding <=> query_embedding) as similarity
  from public.segment_windows w
  join public.segments s on s.id = w.segment_id
  where s.verified and w.embedding is not null;
$$;

revoke execute on function public.match_segment_windows from public, anon, authenticated;
