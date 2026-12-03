-- Keep existing study assignments valid while allowing the Negative option.
alter table public.participants drop constraint participants_writing_help_check,
  add constraint participants_writing_help_check
  check (writing_help in ('off', 'clearer', 'gentler', 'best', 'negative'));
