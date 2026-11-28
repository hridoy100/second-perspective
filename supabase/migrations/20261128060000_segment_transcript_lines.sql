-- Timestamped transcript lines for each clip ([[seconds, text], ...]), so moments inside a clip
-- (reflection / learning / improvement) can be placed at the exact second their words are spoken.
alter table public.segments add column transcript_lines jsonb;
