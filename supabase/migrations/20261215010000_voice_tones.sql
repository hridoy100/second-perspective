-- Tone of voice, for every spoken input: the Speak buttons (situation, thought, rewrite, follow-up) and each participant
-- turn of the live voice chat. `features` are measured in the browser (loudness, pitch, pitch range, pauses, speaking
-- rate; web/src/lib/prosody.ts). Speak recordings also get an AI tone label from the audio, which the participant sees
-- and can confirm or correct. No audio is stored. Server-only, like the other tables (RLS on, no policies).
create table public.voice_tones (
  id               uuid primary key default gen_random_uuid(),
  participant_id   uuid not null references public.participants(id) on delete cascade,
  entry_id         uuid references public.entries(id) on delete cascade,
  voice_id         uuid references public.voice_sessions(id) on delete cascade,
  source           text not null check (source in ('situation', 'thought', 'rewrite', 'follow_up', 'voice_chat')),
  features         jsonb,
  label            text,              -- calm, hopeful, neutral, tense, worried, sad, tired, frustrated
  confidence       text check (confidence in ('low', 'medium', 'high')),
  note             text,              -- a short description of how it sounded ("spoke quietly, with long pauses")
  model            text,
  confirmed        boolean,           -- the participant said the label was right (true) or not (false)
  corrected_label  text,              -- their own label, when they corrected it
  created_at       timestamptz not null default now()
);

create index voice_tones_participant_idx on public.voice_tones (participant_id);
create index voice_tones_entry_idx on public.voice_tones (entry_id);

alter table public.voice_tones enable row level security;
