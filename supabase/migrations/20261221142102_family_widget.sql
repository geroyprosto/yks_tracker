-- Aile devices have read-only access to numeric summaries. No student session
-- or plain pairing credential is stored. All calls through the server gateway.
create table private.family_devices (
  user_id uuid references auth.users(id) on delete cascade,
  slot text not null check (slot in ('mother','father')),
  code_hash text unique check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  device_hash text unique check (device_hash ~ '^[0-9a-f]{64}$'),
  last_seen timestamptz,
  primary key (user_id,slot),
  check ((code_hash is null) = (expires_at is null)),
  check ((device_hash is null) <> (code_hash is null))
);
create table private.family_book (
  user_id uuid primary key references auth.users(id) on delete cascade,
  start_day date not null,
  paid bigint not null default 0 check (paid >= 0)
);
create table private.family_reports (
  user_id uuid references auth.users(id) on delete cascade,
  report_day date not null,
  summary jsonb not null,
  primary key(user_id,report_day)
);
alter table private.family_devices enable row level security;
alter table private.family_book enable row level security;
alter table private.family_reports enable row level security;
revoke all on private.family_devices,private.family_book,private.family_reports from public,anon,authenticated,service_role;

-- Match secondsByDay: split intervals at Istanbul midnight, cap live
-- countdowns, include manual entries exactly once. Round only after adding
-- each day's seconds, in kuruş. Tests and exam scores are separate records.
create function private.family_totals(actor uuid, stamp timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
with bounds as (
  select (stamp at time zone 'Europe/Istanbul')::date as today,
         date_trunc('week',stamp at time zone 'Europe/Istanbul')::date as monday,
         b.start_day, b.paid
  from private.family_book b where b.user_id=actor
), spans as (
  select i.started_at as t0, least(stamp, coalesce(i.ended_at,
      case when s.mode='countdown' then i.started_at +
      make_interval(secs=>greatest(s.target_seconds-s.accumulated_seconds,0)) else stamp end)) as t1
  from public.study_intervals i join public.study_sessions s on i.session_id=s.id and i.user_id=s.user_id
  cross join bounds b
  where i.user_id=actor and i.started_at<stamp and
    (i.ended_at is null or i.ended_at > (b.start_day::timestamp at time zone 'Europe/Istanbul'))
), parts as (
  select day::date as d,0 as q,extract(epoch from
    least(t1, (day + interval '1 day') at time zone 'Europe/Istanbul') -
    greatest(t0,day at time zone 'Europe/Istanbul')) as sec
  from spans cross join bounds b cross join lateral generate_series(
    greatest(date_trunc('day',t0 at time zone 'Europe/Istanbul'),b.start_day::timestamp),
    date_trunc('day',t1 at time zone 'Europe/Istanbul'), interval '1 day') day
  where t1>t0
  union all
  select study_date,0,duration_seconds from public.manual_study_entries cross join bounds b
    where user_id=actor and study_date between b.start_day and b.today
  union all
  select practice_date,question_count,0 from public.practice_entries cross join bounds b
    where user_id=actor and practice_date between b.start_day and b.today
), days as (
  select d,sum(q)::bigint as q,floor(sum(sec))::bigint as s,
    (sum(q)*100+round(floor(sum(sec))*1000/3600))::bigint as amount
  from parts group by d
), weekly as (
  select x::date as d,q,s,amount from bounds b cross join lateral
    generate_series(b.monday::timestamp,b.today::timestamp,interval '1 day') x
    left join days on d=x::date
)
select jsonb_build_object(
  'date', today,'monday',monday,'asOf',stamp,
  'days',(select jsonb_agg(jsonb_build_object('date',d,'questions',coalesce(q,0),'seconds',coalesce(s,0),
    'amount',coalesce(amount,0),'recorded',q is not null) order by d) from weekly),
  'week',(select jsonb_build_object('questions',coalesce(sum(q),0),'seconds',coalesce(sum(s),0),
    'amount',coalesce(sum(amount),0)) from weekly),
  'balance',coalesce((select sum(amount) from days),0)-paid)
from bounds;
$$;
revoke all on function private.family_totals(uuid,timestamptz) from public,anon,authenticated,service_role;

-- One immutable summary at 22.00. Live totals continue to reflect late edits.
create function private.family_evening()
returns void language sql security invoker set search_path='' as $$
  insert into private.family_reports(user_id,report_day,summary)
    select b.user_id,(now() at time zone 'Europe/Istanbul')::date,private.family_totals(b.user_id,now())
    from private.family_book b join public.owner_allowlist o using(user_id)
    join public.classroom_accounts a on a.id=b.user_id and a.role='student' and a.status='approved'
    on conflict do nothing;
  delete from private.family_reports where report_day < (now() at time zone 'Europe/Istanbul')::date - 14;
$$;
revoke all on function private.family_evening() from public,anon,authenticated,service_role;

insert into private.family_book(user_id,start_day)
select o.user_id,date_trunc('week',now() at time zone 'Europe/Istanbul')::date
from public.owner_allowlist o join public.classroom_accounts a on a.id=o.user_id
where a.role='student' and a.status='approved';
-- pg_cron is installed on production (GMT), absent from the PGlite test harness.
do $$ begin
  if exists(select 1 from pg_catalog.pg_extension where extname='pg_cron') then
    perform cron.schedule('yksim-family-2200','0 19 * * *','select private.family_evening()');
  end if;
end $$;

create function private.family_exchange(p_owner uuid,p_token text,p_op text,p_slot text,p_code text,p_paid bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid; member text; result jsonb; deadline timestamptz; stamp timestamptz:=now();
  deny constant jsonb := '{"ok":false}'::jsonb;
begin
  if p_op in ('pair','sync','leave') and p_owner is null and p_token ~ '^[0-9a-f]{64}$' then
    select d.user_id,d.slot into actor,member from private.family_devices d
      where case when p_op='pair' then d.code_hash=p_code and d.expires_at>clock_timestamp()
        else d.device_hash=p_token end for update;
  elsif p_op in ('open','issue','revoke','paid') and p_token is null then
    actor:=p_owner; member:=p_slot;
  else return deny; end if;
  if actor is null or not exists (
    select 1 from public.owner_allowlist o join public.classroom_accounts a on a.id=o.user_id
    where o.user_id=actor and a.status='approved' and a.role='student'
  ) then return deny;end if;
  if p_owner is not null then
    insert into private.family_book(user_id,start_day)
      values(actor,date_trunc('week',stamp at time zone 'Europe/Istanbul')::date) on conflict do nothing;
  end if;
  if p_op='issue' then
    if member is null or member not in ('mother','father') or p_code is null then return deny;end if;
    deadline:=stamp+interval '10 minutes';
    insert into private.family_devices(user_id,slot,code_hash,expires_at)
      values(actor,member,p_code,deadline)
      on conflict(user_id,slot) do update set code_hash=excluded.code_hash,expires_at=excluded.expires_at
        where private.family_devices.device_hash is null;
    if not found then return deny;end if;
  elsif p_op in ('revoke','leave') then
    delete from private.family_devices where user_id=actor and slot=member;
    if p_op='leave' then return jsonb_build_object('ok',true);end if;
  elsif p_op in ('pair','sync') then
    update private.family_devices set last_seen=stamp,device_hash=p_token,code_hash=null,expires_at=null
      where user_id=actor and slot=member;
  elsif p_op='paid' then
    if p_paid is null or p_paid not between 0 and 99999999999 then return deny;end if;
    update private.family_book set paid=p_paid where user_id=actor;
  end if;
  result:=jsonb_build_object('ok',true,'live',private.family_totals(actor,stamp),
    'report',(select summary from private.family_reports where user_id=actor order by report_day desc limit 1));
  if p_owner is null then return result; end if;
  return result || jsonb_build_object('paid',(select paid from private.family_book where user_id=actor),
    'start',(select start_day from private.family_book where user_id=actor),
    'devices',coalesce((select jsonb_object_agg(slot,jsonb_build_object('connected',device_hash is not null,
      'seen',last_seen,'expires',expires_at)) from private.family_devices
      where user_id=actor and (device_hash is not null or expires_at>stamp)),'{}'::jsonb));
end $$;
revoke all on function private.family_exchange(uuid,text,text,text,text,bigint) from public,anon,authenticated;
grant execute on function private.family_exchange(uuid,text,text,text,text,bigint) to service_role;
create function public.yks_family_exchange(p_owner uuid,p_token text,p_op text,p_slot text,p_code text,p_paid bigint)
returns jsonb language sql security invoker set search_path='' as $$
  select private.family_exchange(p_owner,p_token,p_op,p_slot,p_code,p_paid)
$$;
revoke all on function public.yks_family_exchange(uuid,text,text,text,text,bigint) from public,anon,authenticated;
grant execute on function public.yks_family_exchange(uuid,text,text,text,text,bigint) to service_role;
