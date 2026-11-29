-- Narrative codes for the researcher analysis view: each original thought (entries.thought) and each participant
-- rewrite (rewrites.rewrite) scored on three story dimensions by an LLM, blind to condition and to whether the text
-- is an original or a rewrite. Written and read only by the `analysis` edge function (admin token).
--   permanence 0-3: 0 = temporary or one-off ... 3 = permanent and global ("never", "always", a fixed trait)
--   self_blame 0-3: 0 = causes placed in circumstances or shared ... 3 = all about the person's own flaws or worth
--   agency     0-3: 0 = no control or next step ... 3 = a clear, concrete next step
-- `absolutes` is a word count from a fixed absolutist-word list (Al-Mosaiwi & Johnstone, 2018), no LLM involved.

create table public.narrative_codes (
  kind        text not null check (kind in ('thought', 'rewrite')),
  source_id   uuid not null,                          -- entries.id for a thought, rewrites.id for a rewrite
  permanence  smallint not null check (permanence between 0 and 3),
  self_blame  smallint not null check (self_blame between 0 and 3),
  agency      smallint not null check (agency between 0 and 3),
  absolutes   smallint not null default 0,
  note        text check (char_length(note) <= 300),  -- the model's one-line reason, for spot checks
  model       text,
  created_at  timestamptz not null default now(),
  primary key (kind, source_id)
);

alter table public.narrative_codes enable row level security;
-- No policies: only the service role (edge functions) can read or write.
