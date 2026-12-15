-- Automatic video discovery (supabase/functions/discover). Nothing here is shown to participants: a clip reaches them
-- only after a researcher approves it, which copies it into `segments` as verified.

-- A gap: a storyline chapter (or the whole video section) that found no fitting moment. Only the situation card, the
-- AI's concern category and themes are kept, never the participant's words, and only these go into YouTube searches.
create table public.video_gaps (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  entry_id    uuid references public.entries(id) on delete set null,
  source      text not null default 'participant' check (source in ('participant', 'researcher')),
  scenario    text,
  concern     text,
  themes      text[] not null default '{}',
  chapters    text[] not null default '{}',             -- felt / turn / helped
  status      text not null default 'new' check (status in ('new', 'searched', 'failed', 'skipped')),
  queries     text[] not null default '{}',             -- the searches the AI wrote
  note        text
);
create index video_gaps_recent_idx on public.video_gaps (created_at desc);

-- Every YouTube video a search turned up, so the same video is never suggested twice.
create table public.discovered_videos (
  video_id     text primary key,
  gap_id       bigint references public.video_gaps(id) on delete set null,
  created_at   timestamptz not null default now(),
  title        text not null,
  channel      text not null,
  duration     int,                                     -- seconds
  found_by     text,                                    -- the search that found it
  status       text not null default 'needs_transcript'
               check (status in ('needs_transcript', 'scanned', 'no_fit', 'no_transcript', 'skipped')),
  transcript   jsonb,                                   -- [{start, text, duration}], uploaded by scripts/shortlist.py
  note         text
);

-- Moments the AI found in a discovered video, waiting for a researcher.
create table public.video_candidates (
  id                text primary key,                   -- yt_<video id>_<start>, the id it gets in segments
  video_id          text not null references public.discovered_videos(video_id) on delete cascade,
  gap_id            bigint references public.video_gaps(id) on delete set null,
  created_at        timestamptz not null default now(),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_at       timestamptz,
  scenario          text,
  score             int,
  safe              boolean,
  reason            text,
  channel           text not null,
  title             text not null,
  start_seconds     int not null check (start_seconds >= 0),
  end_seconds       int not null check (end_seconds > start_seconds),
  speaker_context   text,
  challenge         text not null,
  how_they_coped    text,
  summary           text not null,
  themes            text[] not null default '{}',
  thinking_traps    text[] not null default '{}',
  content_warnings  text[] not null default '{}',
  transcript_excerpt text,
  transcript_lines  jsonb,
  arc               jsonb
);
create index video_candidates_status_idx on public.video_candidates (status, created_at desc);

alter table public.video_gaps        enable row level security;
alter table public.discovered_videos enable row level security;
alter table public.video_candidates  enable row level security;
-- No policies: only the service role (the discover function) can read or write.
