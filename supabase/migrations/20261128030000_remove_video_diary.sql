-- The video-diary input (20261128020000) was dropped: participants only type.
alter table public.entries drop column if exists diary_transcript;
alter table public.entries drop column if exists input_mode;
