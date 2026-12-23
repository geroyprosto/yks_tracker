-- Retire the journal without deleting authored entries, old reports, receipts or billing history.
-- All other commands continue through their existing permission and revision checks.

create or replace function public.yks_command(request_id uuid,command_type text,payload jsonb)
 returns jsonb language sql security invoker set search_path='' as $$
 select case
  when command_type='task.delete' then private.task_delete_command(request_id,command_type,payload)
  when command_type='manual_study.create' then private.manual_study_command(request_id,command_type,payload)
  when command_type in ('exam.create','exam.update','exam.delete') then private.exam_command(request_id,command_type,payload)
  when command_type in ('day.mark','day.unmark') then private.day_mark_command(request_id,command_type,payload)
  when command_type in ('practice.create','practice.update','practice.delete') then private.practice_command(request_id,command_type,payload)
  else private.command(request_id,command_type,payload)
 end
$$;

drop function private.journal_command(uuid,text,jsonb);
drop function private.journal_analysis_setting_command(uuid,text,jsonb);
drop function public.journal_ai_suggestion_claim(uuid,uuid,text,integer,numeric,numeric);
drop function public.journal_ai_suggestion_finalize(uuid,uuid,uuid,jsonb,jsonb,numeric);
drop function public.journal_ai_suggestion_fail(uuid,uuid,uuid,text);

-- Keep the archive under RLS and preserve the account deletion cascades.
revoke all on public.journal_entries, public.journal_ai_suggestions from public,anon,authenticated;
drop trigger state_cache_changed on public.journal_entries;
drop trigger state_cache_truncated on public.journal_entries;
alter table public.profiles drop column journal_analysis_enabled;

-- Preserve every other selection, including unfinished onboarding.
alter table public.education_profiles alter column modules set default
 '{"tasks":true,"timer":true,"results":true,"statistics":true}'::jsonb;
update public.education_profiles set modules=modules-'journal',revision=revision+1
 where modules ? 'journal';
update public.education_drafts set data=data #- '{profile,modules,journal}',revision=revision+1,updated_at=now()
 where (data #> '{profile,modules}') ? 'journal';

create or replace function private.education_validate_setup(value jsonb,draft_mode boolean default false) returns void language plpgsql set search_path='' as $$
declare p jsonb:=value->'profile';t jsonb:=value->'term';c jsonb;k text;begin
 perform private.check_keys(value,array['profile','term','courses','expected_revision']);
 if value is null or not(value ?& array['profile','term','courses']) then raise exception 'INVALID_INPUT';end if;
 perform private.check_keys(p,array['education_level','yks_goal','grade','department','university_year','yks_track','modules']);
 if p is null or not(p ?& array['education_level','yks_goal','grade','department','university_year','yks_track','modules']) or p->>'education_level' not in ('high_school','university','graduate') or jsonb_typeof(p->'yks_goal') is distinct from 'boolean' or p->>'yks_track' not in ('sayisal','esit_agirlik','sozel','dil','undecided') then raise exception 'INVALID_INPUT';end if;
 if jsonb_typeof(p->'department') is distinct from 'string' or length(p->>'department')>160 or jsonb_typeof(p->'university_year') is distinct from 'string' or length(p->>'university_year')>40 then raise exception 'INVALID_INPUT';end if;
 if p->'grade' is distinct from 'null'::jsonb and (jsonb_typeof(p->'grade') is distinct from 'number' or (p->>'grade')::numeric not between 9 and 12 or (p->>'grade')::numeric<>trunc((p->>'grade')::numeric)) then raise exception 'INVALID_INPUT';end if;
 if not draft_mode and ((p->>'education_level'='high_school' and (jsonb_typeof(p->'grade') is distinct from 'number' or (p->>'grade')::numeric not between 9 and 12 or (p->>'grade')::numeric<>trunc((p->>'grade')::numeric))) or (p->>'education_level'<>'high_school' and p->'grade' is distinct from 'null'::jsonb) or (p->>'education_level'='graduate' and p->'yks_goal'<>'true'::jsonb)) then raise exception 'INVALID_INPUT';end if;
 perform private.check_keys(p->'modules',array['tasks','timer','results','statistics']);
 foreach k in array array['tasks','timer','results','statistics'] loop if jsonb_typeof(p->'modules'->k) is distinct from 'boolean' then raise exception 'INVALID_INPUT';end if;end loop;
 if t is distinct from 'null'::jsonb then
  perform private.check_keys(t,array['id','academic_year','name','starts_on','ends_on']);
  if coalesce(length(btrim(t->>'academic_year')),0) not between (case when draft_mode then 0 else 1 end) and 40 or coalesce(length(btrim(t->>'name')),0) not between (case when draft_mode then 0 else 1 end) and 80 then raise exception 'INVALID_INPUT';end if;
  if t->>'starts_on' is not null and (t->>'starts_on' !~ '^\d{4}-\d{2}-\d{2}$' or (t->>'starts_on')::date::text<>t->>'starts_on') then raise exception 'INVALID_INPUT';end if;
  if t->>'ends_on' is not null and (t->>'ends_on' !~ '^\d{4}-\d{2}-\d{2}$' or (t->>'ends_on')::date::text<>t->>'ends_on') then raise exception 'INVALID_INPUT';end if;
  if not draft_mode and (t->>'ends_on')::date<(t->>'starts_on')::date then raise exception 'INVALID_INPUT';end if;
 end if;
 if jsonb_typeof(value->'courses') is distinct from 'array' or jsonb_array_length(value->'courses')>100 then raise exception 'INVALID_INPUT';end if;
 for c in select * from jsonb_array_elements(value->'courses') loop
  perform private.check_keys(c,array['name','context','exam']);
  if coalesce(length(btrim(c->>'name')),0) not between 1 and 120 or coalesce(c->>'context','') not in ('school','yks') or (c->>'context'='school' and ((t='null'::jsonb and not draft_mode) or c->>'exam' is not null)) or (c->>'context'='yks' and coalesce(c->>'exam','') not in ('TYT','AYT')) then raise exception 'INVALID_INPUT';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(value->'courses') as entries(item) group by private.education_course_key(item->>'name'),item->>'context',item->>'exam' having count(*)>1) then raise exception 'DUPLICATE_COURSE';end if;
end $$;

-- Older browser bundles call .map on this array. Keep it empty during client upgrades.
-- Neither dashboard reads the archive. Analysis sources below omit the key completely.

create or replace function public.yks_state_before_education() returns jsonb
 language sql security invoker set search_path='' as $$
 with base as materialized (select private.state() as value)
 select base.value || jsonb_build_object(
  'practice_entries',coalesce(
   (select jsonb_agg(to_jsonb(p)-'user_id' order by p.practice_date desc,p.created_at desc,p.id)
    from public.practice_entries p where p.user_id=(select auth.uid())),'[]'::jsonb),
  'exam_formats',coalesce(
   (select jsonb_agg(to_jsonb(f) order by f.code,f.version desc)
    from public.exam_format_versions f),'[]'::jsonb),
  'exams',coalesce(
   (select jsonb_agg(
      (to_jsonb(e)-'user_id') || jsonb_build_object('results',coalesce(
       (select jsonb_agg(to_jsonb(r)-'exam_id'-'user_id' order by r.section_key)
        from public.exam_results r where r.exam_id=e.id),'[]'::jsonb))
       order by e.exam_date desc,e.created_at desc,e.id)
    from public.exams e where e.user_id=(select auth.uid())),'[]'::jsonb),
  'journal_entries','[]'::jsonb,
  'day_marks',coalesce(
   (select jsonb_agg(to_jsonb(d)-'user_id' order by d.mark_date desc)
    from public.day_marks d where d.user_id=(select auth.uid())),'[]'::jsonb)
 ) from base
$$;

create or replace function private.dashboard_state() returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.require_owner();at_time timestamptz:=date_trunc('second',clock_timestamp());value jsonb;
begin
 perform private.initialize_owner(actor);
 perform private.settle_countdown(actor,at_time);
 select jsonb_build_object(
  'server_now',at_time,
  'settings',(select to_jsonb(p)-'user_id'-'updated_at' from public.profiles p where p.user_id=actor),
  'tasks',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.plan_date,t.position,t.created_at,t.id) from public.tasks t where t.user_id=actor),'[]'::jsonb),
  'topics',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.exam,t.subject,t.name) from public.topics t where t.user_id=actor),'[]'::jsonb),
  'sessions',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.started_at desc) from public.study_sessions t where t.user_id=actor),'[]'::jsonb),
  'intervals',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.started_at) from public.study_intervals t where t.user_id=actor),'[]'::jsonb),
  'manual_study_entries',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.study_date desc,t.created_at desc,t.id) from public.manual_study_entries t where t.user_id=actor),'[]'::jsonb),
  'day_plans',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.plan_date) from (
   select distinct on (v.plan_date) v.* from public.daily_plan_versions v where v.user_id=actor order by v.plan_date,v.version desc
  ) t),'[]'::jsonb),
  'topic_history',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.changed_at desc) from public.topic_history t where t.user_id=actor),'[]'::jsonb),
  'practice_entries',coalesce((select jsonb_agg(to_jsonb(p)-'user_id' order by p.practice_date desc,p.created_at desc,p.id) from public.practice_entries p where p.user_id=actor),'[]'::jsonb),
  'exam_formats',coalesce((select jsonb_agg(to_jsonb(f) order by f.code,f.version desc) from public.exam_format_versions f),'[]'::jsonb),
  'exams',coalesce((select jsonb_agg(
   (to_jsonb(e)-'user_id')||jsonb_build_object('results',coalesce((select jsonb_agg(to_jsonb(r)-'exam_id'-'user_id' order by r.section_key) from public.exam_results r where r.exam_id=e.id),'[]'::jsonb))
   order by e.exam_date desc,e.created_at desc,e.id) from public.exams e where e.user_id=actor),'[]'::jsonb),
  'journal_entries','[]'::jsonb,
  'day_marks',coalesce((select jsonb_agg(to_jsonb(d)-'user_id' order by d.mark_date desc) from public.day_marks d where d.user_id=actor),'[]'::jsonb),
  'education',private.education_state_for(actor)
 ) into value;
 return value;
end $$;

create or replace function private.analysis_source_state_for(p_user_id uuid) returns jsonb
 language sql security definer set search_path='' as $$
 select jsonb_build_object(
  'server_now',date_trunc('second',clock_timestamp()),
  'settings',(select to_jsonb(p)-'user_id'-'updated_at'
   from public.profiles p where p.user_id=p_user_id),
  'tasks',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by plan_date,position,created_at,id)
   from public.tasks t where t.user_id=p_user_id),'[]'::jsonb),
  'topics',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by exam,subject,name)
   from public.topics t where t.user_id=p_user_id),'[]'::jsonb),
  'sessions',coalesce((select jsonb_agg(to_jsonb(s)-'user_id' order by started_at desc)
   from public.study_sessions s where s.user_id=p_user_id),'[]'::jsonb),
  'intervals',coalesce((select jsonb_agg(to_jsonb(i)-'user_id' order by started_at)
   from public.study_intervals i where i.user_id=p_user_id),'[]'::jsonb),
  'day_plans',coalesce((select jsonb_agg(to_jsonb(d)-'user_id' order by plan_date,version desc)
   from public.daily_plan_versions d where d.user_id=p_user_id),'[]'::jsonb),
  'topic_history',coalesce((select jsonb_agg(to_jsonb(h)-'user_id' order by changed_at desc)
   from public.topic_history h where h.user_id=p_user_id),'[]'::jsonb),
  'practice_entries',coalesce((select jsonb_agg(to_jsonb(p)-'user_id' order by practice_date desc,created_at desc,id)
   from public.practice_entries p where p.user_id=p_user_id),'[]'::jsonb),
  'exam_formats',coalesce((select jsonb_agg(to_jsonb(f) order by code,version desc)
   from public.exam_format_versions f),'[]'::jsonb),
  'exams',coalesce((select jsonb_agg(
   (to_jsonb(e)-'user_id') || jsonb_build_object('results',coalesce(
    (select jsonb_agg(to_jsonb(r)-'exam_id'-'user_id' order by section_key)
     from public.exam_results r where r.exam_id=e.id),'[]'::jsonb))
   order by exam_date desc,created_at desc,id)
   from public.exams e where e.user_id=p_user_id),'[]'::jsonb),
  'day_marks',coalesce((select jsonb_agg(to_jsonb(d)-'user_id' order by mark_date desc)
   from public.day_marks d where d.user_id=p_user_id),'[]'::jsonb)
 )
$$;

-- Revalidate every pre-upgrade cached state, even accounts without an education profile.
update private.state_cache_global_generation set generation=generation+1 where singleton;

-- Do not copy private observations from older completed reports into a new run.
create function private.study_comparison_metrics(metrics jsonb) returns jsonb
 language sql immutable strict security invoker set search_path='' as $$
 select metrics - array['diary_insights','diary_observations','journal_note','data_gaps']
$$;
revoke all on function private.study_comparison_metrics(jsonb) from public,anon,authenticated,service_role;

create or replace function public.coaching_context(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare previous private.coaching_runs;
begin
 perform private.analysis_require_target_study_user(p_user_id);
 select * into previous from private.coaching_runs where user_id=p_user_id and status='completed' order by cutoff desc limit 1;
 return jsonb_build_object('plan',(select plan from private.coaching_plans where user_id=p_user_id),
 'previous_cutoff',previous.cutoff,'previous_report_id',previous.report_id,'previous_metrics',private.study_comparison_metrics(previous.metrics),
 'homework_results',coalesce((select jsonb_agg(h.receipt || jsonb_build_object('task_ids',case when h.task_id is null then '[]'::jsonb else jsonb_build_array(h.task_id) end,'status',case when h.task_id is null then 'removed' else h.receipt->>'status' end))
 from private.coaching_homework h where h.user_id=p_user_id and h.created_at>=date_trunc('week',now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul'),'[]'::jsonb));
end $$;

create or replace function public.coaching_run_begin(p_user_id uuid,p_run_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare run private.coaching_runs; previous private.coaching_runs; cutoff_time timestamptz:=clock_timestamp(); source jsonb;
begin
 perform private.analysis_require_target_study_user(p_user_id);
 select * into run from private.coaching_runs where user_id=p_user_id and run_id=p_run_id;
 if found then
  if run.status='running' and run.lease_until>now() then raise exception 'COACHING_BUSY'; end if;
  if run.status<>'completed' then
   if exists(select 1 from private.coaching_runs other
     where other.user_id=p_user_id and other.run_id<>p_run_id
      and other.status='running' and other.lease_until>now()) then
    raise exception 'COACHING_BUSY';
   end if;
   update private.coaching_runs set status='running',lease_until=now()+interval '5 minutes'
    where user_id=p_user_id and run_id=p_run_id returning * into run;
  end if;
  -- Retries may refer to a frozen pre-upgrade state. Filter the returned copy only.
  run.source_state:=run.source_state-'journal_entries' #- '{settings,journal_analysis_enabled}'
    #- '{education,profile,modules,journal}' #- '{education,draft,data,profile,modules,journal}';
  run.previous_metrics:=private.study_comparison_metrics(run.previous_metrics);
  run.metrics:=private.study_comparison_metrics(run.metrics);
  return to_jsonb(run)-'user_id';
 end if;
 if exists(select 1 from private.coaching_runs where user_id=p_user_id and status='running' and lease_until>now()) then raise exception 'COACHING_BUSY'; end if;
 select * into previous from private.coaching_runs where user_id=p_user_id and status='completed' order by cutoff desc limit 1;
 source:=public.analysis_source_state(p_user_id)||jsonb_build_object('server_now',cutoff_time);
 -- Only the final day-plan version is needed by the planner; retain immutable raw task state.
 source:=source||jsonb_build_object('day_plans',coalesce((select jsonb_agg(to_jsonb(d)-'user_id') from
 (select distinct on (plan_date) * from public.daily_plan_versions where user_id=p_user_id order by plan_date,version desc) d),'[]'::jsonb));
 insert into private.coaching_runs(user_id,run_id,cutoff,previous_cutoff,previous_report_id,source_state,previous_metrics,plan)
 values(p_user_id,p_run_id,cutoff_time,coalesce(previous.cutoff,(select max(created_at) from public.analysis_reports where user_id=p_user_id and status='completed')),
 previous.report_id,source,private.study_comparison_metrics(previous.metrics),(select plan from private.coaching_plans where user_id=p_user_id)) returning * into run;
 return to_jsonb(run)-'user_id';
end $$;

-- Only report generation can now mark an AI request as sent.
create or replace function public.ai_mark_sent(p_user_id uuid,p_kind text,p_id uuid,p_request_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.analysis_require_target_study_user(p_user_id);
 if p_kind is distinct from 'report' then raise exception 'INVALID_INPUT'; end if;
 if not exists(select 1 from private.ai_budget_policy where singleton and enabled and monthly_budget_usd is not null)
 then raise exception 'AI_DISABLED'; end if;
 update public.analysis_reports set provider_sent_at=clock_timestamp()
 where user_id=p_user_id and id=p_id and request_id=p_request_id and status='running' and provider_sent_at is null;
 if not found then raise exception 'STALE_ATTEMPT'; end if;
end $$;

-- Omit both archived actions and old preference changes from the usage breakdown.
create or replace function private.classroom_usage_summary(p_days integer, p_include_owner boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  as_of timestamptz := statement_timestamp();
  today date := (as_of at time zone 'Europe/Istanbul')::date;
  start_day date;
  previous_start date;
  result jsonb;
begin
  if not private.is_browser_session() or not exists (
    select 1 from public.classroom_accounts
    where id = auth.uid() and role = 'admin' and status = 'approved'
  ) then raise exception 'ADMIN_REQUIRED'; end if;
  if p_days is null or p_days not in (7, 30, 90) or p_include_owner is null then
    raise exception 'INVALID_INPUT';
  end if;
  start_day := today - p_days + 1;
  previous_start := start_day - p_days;

  with students as materialized (
    select a.id from public.classroom_accounts a
    where a.status = 'approved' and a.role = 'student'
      and (p_include_owner or not exists (select 1 from public.owner_allowlist o where o.user_id = a.id))
  ), events as (
    select r.user_id, r.created_at,
      case split_part(r.command_type, '.', 1)
        when 'timer' then 'timer'
        when 'task' then 'tasks'
        when 'topic' then 'topics'
        when 'manual_study' then 'manual'
        when 'exam' then 'exams'
        when 'exam_import' then 'exams'
        when 'practice' then 'practice'
        when 'plan' then 'plan'
        when 'day' then 'plan'
        when 'settings' then 'settings'
        else 'other' end as feature
    from public.command_receipts r join students s on s.id = r.user_id
    where r.created_at <= as_of and r.command_type not like 'journal.%'
      and r.command_type <> 'settings.journal_analysis.set' and not exists (
      select 1 from public.audit_log l where l.source = 'mcp'
        and l.user_id = r.user_id and l.new_value ->> 'request_id' = r.request_id::text
    )
    union all
    select r.user_id, r.created_at, 'education' from private.education_receipts r
    join students s on s.id = r.user_id where r.created_at <= as_of and r.command_type <> 'draft.save'
    union all
    select r.user_id, r.created_at, 'medicine' from private.medicine_receipts r
    join students s on s.id = r.user_id where r.created_at <= as_of
  ), daily as materialized (
    select user_id, (created_at at time zone 'Europe/Istanbul')::date as dt, feature, count(*) as n
    from events group by 1, 2, 3
  ), activity as (
    select user_id, count(distinct dt) filter(where dt >= start_day) as active_days,
      bool_or(dt < start_day) as prior
    from daily where dt >= previous_start group by user_id
  ), counts as (
    select count(*) filter(where active_days > 0) as active,
      count(*) filter(where prior) as previous,
      count(*) filter(where prior and active_days > 0) as returning,
      count(*) filter(where active_days >= 2) as repeat,
      count(*) filter(where active_days >= 7) as frequent
    from activity
  ), features as (
    select feature, count(distinct user_id) as students, sum(n) as actions
    from daily where dt >= start_day group by feature
  ), calendar as (
    select start_day + i as dt from generate_series(0, p_days - 1) i
  ), actions as (
    select dt, count(distinct user_id) as active, sum(n) as total
    from daily where dt >= start_day group by dt
  ), study as (
    -- Clamp both endpoints to the requested days before splitting at local midnight.
    -- A pause across midnight contributes no study to either day.
    select (slice.dt)::date as dt,
      sum(extract(epoch from (least(i.ended_at, as_of, (slice.dt + interval '1 day') at time zone 'Europe/Istanbul') -
        greatest(i.started_at, slice.dt at time zone 'Europe/Istanbul'))))::bigint as seconds
    from public.study_intervals i join students s on s.id = i.user_id
    join public.study_sessions t on t.user_id = i.user_id and t.id = i.session_id
    cross join lateral generate_series(
      greatest(start_day, (i.started_at at time zone 'Europe/Istanbul')::date)::timestamp,
      least(today, (i.ended_at at time zone 'Europe/Istanbul')::date)::timestamp,
      interval '1 day') as slice(dt)
    where t.status = 'finished' and i.started_at < as_of and i.ended_at > (start_day::timestamp at time zone 'Europe/Istanbul')
    group by 1
  ), manual as (
    select m.study_date as dt, sum(m.duration_seconds) as seconds
    from public.manual_study_entries m join students s on s.id = m.user_id
    where m.study_date between start_day and today group by m.study_date
  ), chart as (
    select c.dt, coalesce(a.active,0) as active, coalesce(a.total,0) as actions,
      coalesce(t.seconds,0) as timer_seconds, coalesce(m.seconds,0) as manual_seconds
    from calendar c left join actions a using(dt) left join study t using(dt) left join manual m using(dt)
  )
  select jsonb_build_object(
    'asOf', as_of, 'start', start_day, 'end', today, 'previousStart', previous_start,
    'previousEnd', start_day - 1, 'includeOwner', p_include_owner,
    'students', (select count(*) from students), 'active', counts.active,
    'previous', counts.previous, 'returning', counts.returning, 'repeat', counts.repeat,
    'frequent', counts.frequent, 'lastActionDay', (select max(dt) from daily),
    'timerSeconds', (select sum(timer_seconds) from chart), 'manualSeconds', (select sum(manual_seconds) from chart),
    'days', (select jsonb_agg(jsonb_build_object('date', dt, 'active', active, 'actions', actions,
      'timerSeconds', timer_seconds, 'manualSeconds', manual_seconds) order by dt) from chart),
    'features', coalesce((select jsonb_agg(jsonb_build_object('feature', feature, 'students', students, 'actions', actions)
       order by students desc, actions desc, feature) from features), '[]'::jsonb)
  ) into result from counts;
  return result;
end
$$;
