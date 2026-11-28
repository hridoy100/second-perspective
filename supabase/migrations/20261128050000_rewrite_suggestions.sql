-- Type-ahead suggestions in the rewrite box: how many the participant saw while writing an attempt,
-- and which ones they accepted with Tab ([{kind: "start" | "continue", text}]). Measures AI influence on rewrites.
alter table public.rewrites add column suggestions_shown int not null default 0;
alter table public.rewrites add column suggestions_accepted jsonb not null default '[]';
