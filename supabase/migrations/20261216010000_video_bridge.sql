-- The video explanation at the end of the conversation (reframe action "video_bridge"): why the storyline below was
-- suggested, how each moment relates to the participant's situation, and what they could take from it. Stored as a
-- follow-up row: `message` names the moments it explains, `reply` holds the explanation as JSON.
alter table public.followups drop constraint if exists followups_kind_check;
alter table public.followups add constraint followups_kind_check
  check (kind in ('message', 'restyle', 'not_fit', 'next_step', 'video_bridge'));
