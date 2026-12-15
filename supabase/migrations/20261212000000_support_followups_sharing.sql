-- Milestone 3: response style, clarifying questions, follow-ups and sharing consent.

-- How the participant asked the tool to respond, and their answers to the optional quick questions:
-- {"mode": "listen|perspective|plan", "tone": "gentle|balanced|direct", "clarifications": [{"question", "answer"}]}
alter table public.entries add column support jsonb;

-- One row per follow-up message after a reframe (written by the `reframe` edge function, action "follow_up").
create table public.followups (
  id              uuid primary key default gen_random_uuid(),
  entry_id        uuid references public.entries(id) on delete cascade,
  participant_id  uuid references public.participants(id) on delete cascade,
  kind            text not null check (kind in ('message', 'restyle', 'not_fit', 'next_step')),
  mode            text check (mode in ('listen', 'perspective', 'plan')),
  tone            text check (tone in ('gentle', 'balanced', 'direct')),
  message         text not null check (char_length(message) between 1 and 1000),
  reply           text,
  crisis_flagged  boolean not null default false,
  model           text,
  latency_ms      int,
  error           text,
  created_at      timestamptz not null default now()
);

create index followups_entry_idx on public.followups (entry_id);

-- Only the edge function (service role) reads or writes follow-ups.
alter table public.followups enable row level security;

-- 'sharing': the participant's explicit choice at the end about whether their (anonymized) reflections may be quoted.
alter table public.study_responses drop constraint if exists study_responses_section_check;
alter table public.study_responses add constraint study_responses_section_check
  check (section in ('comparison', 'video_diary', 'sharing'));
