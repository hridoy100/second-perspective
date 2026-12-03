-- The video request already computes this vector. Keeping it lets research queries mine the
-- transcript corpus after the response without making another embedding or model request.
alter table public.entries add column video_search_embedding extensions.vector(384);

create function public.discover_video_sources(query_embedding extensions.vector(384))
returns table(video_id text, title text, start_seconds integer, end_seconds integer, excerpt text, similarity float)
language sql stable set search_path = public, extensions as $$
  with best_per_video as (
    select distinct on (c.video_id) c.video_id, c.start_seconds, c.end_seconds, c.text,
           (c.embedding <=> query_embedding) as distance
    from public.transcript_chunks c
    where c.embedding is not null and query_embedding is not null
      and not exists (select 1 from public.segments s where s.video_id = c.video_id and s.verified)
    order by c.video_id, distance, c.start_seconds
  )
  select b.video_id, v.title, b.start_seconds, b.end_seconds, b.text, 1 - b.distance
  from best_per_video b join public.videos v using (video_id)
  order by b.distance, b.video_id limit 3
$$;

-- A live queue, computed on read. No duplicate jobs on retry or obsolete suggestions
-- after a source has been verified. Only the latest representative of each gap is mined.
create view public.retrieval_review_queue with (security_invoker = true) as
with recent as materialized (
  select id, created_at, coalesce(scenario, 'own') as scenario, retrieval->>'concern' as concern,
         segments_shown->0->>'video_id' as first_source, video_search_embedding
  from public.entries
  where condition = 'video' and retrieval->>'version' = 'concern-v1'
    and video_search_embedding is not null and not crisis_flagged and error is null
  order by created_at desc, id limit 100
), recurring as (
  select scenario, first_source from recent r
  where first_source is not null
  group by scenario, first_source
  having count(*) >= 3 and count(distinct nullif(concern, 'other')) >= 2
     and count(*) * 2 >= (select count(*) from recent t where t.scenario = r.scenario)
), flags as (
  select r.*, case when r.first_source is null then 'no supported passage'
                   else 'same first video across concerns' end as reason
  from recent r left join recurring d using (scenario, first_source)
  where r.first_source is null or d.first_source is not null
), gaps as (
  select distinct on (scenario, concern, reason) * from flags
  order by scenario, concern, reason, created_at desc, id
)
select g.scenario, g.concern, g.reason, g.created_at as last_seen, m.*
from gaps g left join lateral public.discover_video_sources(g.video_search_embedding) m on true;

revoke all on function public.discover_video_sources(extensions.vector) from public, anon, authenticated;
revoke all on public.retrieval_review_queue from public, anon, authenticated;
grant execute on function public.discover_video_sources(extensions.vector) to service_role;
grant select on public.retrieval_review_queue to service_role;
