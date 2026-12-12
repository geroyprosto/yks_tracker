-- Read-only product metrics. Compute them on demand from existing records.
-- No event log, identity, per-student summary, command payload or journal text is returned.
create function private.classroom_usage_summary(p_days integer, p_include_owner boolean)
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
        when 'journal' then 'journal'
        when 'plan' then 'plan'
        when 'day' then 'plan'
        when 'settings' then 'settings'
        else 'other' end as feature
    from public.command_receipts r join students s on s.id = r.user_id
    where r.created_at <= as_of and not exists (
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

create function public.classroom_usage_summary(p_days integer, p_include_owner boolean)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.classroom_usage_summary(p_days, p_include_owner)
$$;
revoke all on function private.classroom_usage_summary(integer, boolean),
  public.classroom_usage_summary(integer, boolean) from public, anon, authenticated, service_role;
grant execute on function private.classroom_usage_summary(integer, boolean),
  public.classroom_usage_summary(integer, boolean) to authenticated;
