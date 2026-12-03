-- Adds the "best" writing-suggestion style: the single most helpful small change, clearer or a little more balanced
-- (see WRITING_STYLES in supabase/functions/_shared/prompts.ts). As with every style, the reframe function drops any
-- suggestion that would make the thought harsher or its words stronger.
alter table public.participants drop constraint if exists participants_writing_help_check;
alter table public.participants add constraint participants_writing_help_check
  check (writing_help in ('off', 'clearer', 'gentler', 'best'));
