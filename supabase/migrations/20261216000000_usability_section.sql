-- 'usability': the System Usability Scale (SUS) and two short open questions, answered after each version.
alter table public.study_responses drop constraint if exists study_responses_section_check;
alter table public.study_responses add constraint study_responses_section_check
  check (section in ('comparison', 'video_diary', 'sharing', 'usability'));
