-- Video diary input: how the participant entered the thought, and what the speech-to-text heard.
-- Recordings themselves are never stored (video stays in the browser; audio is only transcribed).
alter table public.entries add column input_mode text not null default 'text' check (input_mode in ('text', 'diary'));
alter table public.entries add column diary_transcript text check (char_length(diary_transcript) <= 8000);
