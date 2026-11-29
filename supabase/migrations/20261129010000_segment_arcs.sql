-- Story arc of each clip, labelled offline by scripts/arcs.py and uploaded by scripts/seed.mjs:
-- {"stages": [{"stage": "setback" | "low_point" | "turning_point" | "coping" | "now" | "advice", "start": <s>}],
--  "tone": [[<s>, -2..2], ...], "model": "...", "reviewed": false}
-- The clip player draws the stages as a coloured strip and the tone as a thin line above the progress bar.
alter table public.segments add column arc jsonb;
