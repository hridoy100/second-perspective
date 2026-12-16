-- The internship field (tech, finance...) a storyline gap is about, so automatic discovery searches for stories from
-- that field. Only one of the fixed field labels is stored, never participant text.
alter table public.video_gaps add column if not exists field text;
