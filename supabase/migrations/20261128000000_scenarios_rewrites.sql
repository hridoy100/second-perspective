-- Scenario-based flow and the "Your turn" rewrite step.

-- Which situation card the participant picked (id from web/src/scenarios.ts, or 'own').
alter table public.entries add column scenario text check (char_length(scenario) <= 40);

-- Belief in the participant's own rewritten thought (compare with belief_after for the original).
alter table public.feedback add column belief_rewrite smallint check (belief_rewrite between 1 and 10);

-- One row per rewrite attempt, with the AI feedback (written by the `rewrite` edge function).
create table public.rewrites (
  id              uuid primary key default gen_random_uuid(),
  entry_id        uuid references public.entries(id) on delete cascade,
  participant_id  uuid references public.participants(id) on delete cascade,
  attempt         smallint not null,
  rewrite         text not null check (char_length(rewrite) between 1 and 1000),
  traps_selected  text[] not null default '{}',   -- thinking traps the participant said they notice
  feedback        text,
  assessment      text check (assessment in ('balanced', 'partly', 'not_yet')),
  still_traps     text[] not null default '{}',   -- traps the AI saw remaining in the rewrite
  crisis_flagged  boolean not null default false,
  model           text,
  latency_ms      int,
  error           text,
  created_at      timestamptz not null default now()
);

create index rewrites_entry_idx on public.rewrites (entry_id);

-- Only the edge function (service role) reads or writes rewrites.
alter table public.rewrites enable row level security;
