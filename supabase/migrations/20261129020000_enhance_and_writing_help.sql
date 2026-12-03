-- Two between-subjects settings, fixed per participant at sign-in (start-session):
--   enhance:      before clips are searched, an AI turns the situation, thought and the participant's ratings
--                 (belief, emotions and intensities) into a fuller description, used only for the clip search.
--                 Both rankings are logged in entries.retrieval either way.
--   writing_help: word-replacement suggestions shown while writing the thought: 'off', 'clearer' (same
--                 harshness, more specific) or 'gentler' (less harsh). Suggestions that would make the thought
--                 harsher are always dropped (severity guard in the reframe function).
alter table public.participants add column enhance boolean not null default false;
alter table public.participants add column writing_help text not null default 'off'
  check (writing_help in ('off', 'clearer', 'gentler'));

-- What happened while the thought was written: suggestions shown and accepted, and the severity score (0-10) of
-- the first scored draft and of the submitted thought.
--   { "help": "gentler", "pacing": {"delay": 2.5, "cooldown": 20, "max": 2, "min_words": 5}, "shown": 3, "accepted": [{"from": "...", "to": "..."}],
--     "severity_first": 8, "severity_final": 6 }
alter table public.entries add column writing jsonb;
