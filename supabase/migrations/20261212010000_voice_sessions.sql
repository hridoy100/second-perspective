-- Live spoken conversations after a response (the "Talk it through" voice mode). Audio goes from the browser straight
-- to OpenAI and is not stored; only the transcript of each finished turn is saved here by the `reframe` edge function.
create table public.voice_sessions (
  id              uuid primary key default gen_random_uuid(),
  entry_id        uuid references public.entries(id) on delete cascade,
  participant_id  uuid references public.participants(id) on delete cascade,
  model           text,
  mode            text check (mode in ('listen', 'perspective', 'plan')),
  tone            text check (tone in ('gentle', 'balanced', 'direct')),
  transcript      jsonb not null default '[]',   -- [{role: "user" | "assistant", text, at}]
  seconds         int,
  crisis_flagged  boolean not null default false,
  ended_at        timestamptz,
  created_at      timestamptz not null default now()
);

create index voice_sessions_entry_idx on public.voice_sessions (entry_id);

-- Only the edge function (service role) reads or writes voice sessions.
alter table public.voice_sessions enable row level security;
