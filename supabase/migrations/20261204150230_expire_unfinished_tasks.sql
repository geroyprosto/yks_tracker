-- Keep only high-priority unfinished tasks for the two days after their plan day.
-- Past plan snapshots retain the original workload for historical statistics.
create function private.expire_unfinished_tasks(
 p_user_id uuid default null, p_at timestamptz default now()
) returns integer language plpgsql security invoker set search_path='' as $$
declare
 actor record;
 today_local date;
 expired_ids uuid[];
 affected integer;
 total_deleted integer := 0;
begin
 for actor in
  select p.user_id,p.timezone from public.profiles p
  where (p_user_id is null or p.user_id=p_user_id) and exists(
   select 1 from public.tasks t where t.user_id=p.user_id and t.progress<1
    and t.plan_date<(p_at at time zone p.timezone)::date
    and (t.priority<>'high' or t.plan_date<(p_at at time zone p.timezone)::date-2)
  ) order by p.user_id
 loop
  -- Use the same owner lock as task/timer commands, then recheck eligibility.
  perform pg_advisory_xact_lock(hashtextextended(actor.user_id::text,0));
  today_local := (p_at at time zone actor.timezone)::date;
  select array_agg(expired.id) into expired_ids from (
   select t.id from public.tasks t
   where t.user_id=actor.user_id and t.progress<1 and t.plan_date<today_local
    and (t.priority<>'high' or t.plan_date<today_local-2)
   order by t.id for update
  ) expired;
  if expired_ids is null then continue; end if;

  update public.study_sessions set task_id=null,revision=revision+1
   where user_id=actor.user_id and task_id=any(expired_ids);
  -- A subsequent analysis must not recreate a discarded automatic review.
  update private.topic_review_stages set status='skipped_past',task_id=null,
   last_error=null,updated_at=p_at
   where user_id=actor.user_id and task_id=any(expired_ids);
  insert into public.audit_log(user_id,entity,entity_id,action,old_value,source)
   select t.user_id,'task',t.id,'task.expire',to_jsonb(t),'system'
   from public.tasks t where t.user_id=actor.user_id and t.id=any(expired_ids);
  delete from public.tasks where user_id=actor.user_id and id=any(expired_ids);
  get diagnostics affected = row_count;
  total_deleted := total_deleted+affected;
 end loop;
 return total_deleted;
end $$;
revoke all on function private.expire_unfinished_tasks(uuid,timestamptz)
 from public,anon,authenticated,service_role;

-- Database scheduling also works while the app is closed and on either host.
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  perform cron.schedule('expire-unfinished-tasks','* * * * *',
   'select private.expire_unfinished_tasks();');
 end if;
end $$;

select private.expire_unfinished_tasks();
