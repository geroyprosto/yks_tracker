-- Device capabilities are provisioned out of band. Only SHA-256 digests live here.
create table private.time_devices(
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('watch','desktop')),
  created_at timestamptz not null default clock_timestamp(),
  unique(user_id,kind)
);
create table private.time_imports(
  user_id uuid not null references auth.users(id) on delete cascade,
  record_id uuid not null,
  source text not null check (source in ('watch','desktop')),
  seq bigint generated always as identity,
  primary key(user_id,record_id)
);
create index time_imports_watch on private.time_imports(user_id,seq) where source='watch';
alter table private.time_devices enable row level security;
alter table private.time_imports enable row level security;
revoke all on private.time_devices,private.time_imports from public,anon,authenticated;

-- Called only by the server route after validation. Bind the owner and device type
-- to the credential and check current account status on every call.
create function private.exchange_study_time(p_hash text, p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid; device text; op text := p_body->>'op';
  payload jsonb; item jsonb; rid uuid; secs integer; v bigint;
  first_time timestamptz; last_time timestamptz; cutoff timestamptz; bookmark uuid;
  page jsonb; next_id uuid; label text;
begin
  select d.user_id,d.kind into actor,device from private.time_devices d
    join public.owner_allowlist o on o.user_id=d.user_id
    join public.classroom_accounts a on a.id=d.user_id and a.status='approved' and a.role='student'
    where d.token_hash=p_hash;
  if actor is null or op is null or op not in ('watch','push','exchange','check')
      or (device='watch')<>(op='watch') then
    return jsonb_build_object('ok',false,'code','denied');
  end if;
  if op='check' then
    select coalesce(max(seq),0) into v from private.time_imports where user_id=actor and source='watch';
    return jsonb_build_object('ok',true,'version',v);
  end if;
  -- Serialize the cursor and the records it represents, including concurrent retries.
  perform pg_advisory_xact_lock(hashtextextended('yksim.time.'||actor::text,0));
  payload:=case when op='watch' then jsonb_build_array(p_body->'record') else p_body->'records' end;
  if jsonb_typeof(payload) is distinct from 'array' or jsonb_array_length(payload)>40 then raise exception 'INVALID_INPUT';end if;
  label:=case when device='watch' then 'Galaxy Watch · Ders' else 'Bilgisayar · Ders' end;
  for item in select value from jsonb_array_elements(payload) loop
    rid:=(item->>'id')::uuid;
    secs:=(item->>'seconds')::integer;
    if rid is null or secs is null or secs not between 1 and 604800 or item->>'source' is distinct from device
        or (device='watch' and (secs>5400 or item->>'kind' is distinct from 'timer')) then raise exception 'INVALID_INPUT';end if;
    if exists(select 1 from private.time_imports where user_id=actor and record_id=rid) then continue;end if;
    -- Original sessions shared by the initial desktop snapshot are never overwritten.
    if exists(select 1 from public.study_sessions where user_id=actor and id=rid)
        or exists(select 1 from public.manual_study_entries where user_id=actor and id=rid) then
      if device='watch' then raise exception 'ID_CONFLICT';end if;
      continue;
    end if;
    if item->>'kind'='timer' then
      first_time:=(item->>'start')::timestamptz; last_time:=(item->>'end')::timestamptz;
      if last_time<first_time or last_time>now()+interval '15 minutes' or first_time<'2020-01-01'::timestamptz
          or jsonb_array_length(item->'intervals') not between 1 and 512 then raise exception 'INVALID_INPUT';end if;
      -- A single atomic insert. No temporary active session, no interruption to
      -- an existing countdown. All FKs, immutable-duration and cache triggers stay on.
      with spans as (
        insert into public.study_intervals(user_id,session_id,started_at,ended_at)
          select actor,rid,(s->>'start')::timestamptz,(s->>'end')::timestamptz
          from jsonb_array_elements(item->'intervals') s
          returning started_at,ended_at
      )
      insert into public.study_sessions(id,user_id,title,study_type,status,started_at,finished_at,accumulated_seconds,mode)
        select rid,actor,label,'Konu anlatımı','finished',first_time,last_time,secs,'stopwatch'
        from spans having count(*)>0 and count(ended_at)=count(*) and min(started_at)>=first_time
          and max(ended_at)<=last_time and abs(sum(extract(epoch from ended_at-started_at))-secs)<=count(*);
      if not found then raise exception 'INVALID_INPUT';end if;
    elsif item->>'kind'='manual' and device='desktop' then
      insert into public.manual_study_entries(id,user_id,study_date,subject,duration_seconds)
        values(rid,actor,(item->>'start')::date,label,secs);
    else raise exception 'INVALID_INPUT';
    end if;
    insert into private.time_imports(user_id,record_id,source) values(actor,rid,device);
  end loop;
  if op='watch' then return jsonb_build_object('ok',true,'id',rid);end if;
  if op='push' then return jsonb_build_object('ok',true);end if;
  cutoff:=(p_body->>'since')::timestamptz;
  bookmark:=(p_body->>'after')::uuid;
  if cutoff is null then raise exception 'INVALID_INPUT';end if;
  -- The only readable fields are durations, time boundaries, opaque IDs and
  -- source. Task titles, course IDs, notes and other study data never cross.
  with candidates as (
    select t.id,'timer' as kind,to_jsonb(t.started_at) as a,to_jsonb(t.finished_at) as b,t.accumulated_seconds as seconds,coalesce(i.source,'web') as source
    from public.study_sessions t left join private.time_imports i on i.record_id=t.id and i.user_id=t.user_id
    where t.user_id=actor and t.status='finished' and t.accumulated_seconds>0
      and (t.finished_at>=cutoff or i.source='watch') and i.source is distinct from 'desktop'
    union all
    select m.id,'manual',to_jsonb(m.study_date),to_jsonb(m.study_date),m.duration_seconds,'web'
    from public.manual_study_entries m where m.user_id=actor and m.created_at>=cutoff and not exists
      (select 1 from private.time_imports i where i.user_id=actor and i.record_id=m.id)
  ), batch as (
    select * from candidates where bookmark is null or id>bookmark order by id limit 40
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'source',b.source,'kind',b.kind,
    'start',b.a,'end',b.b,'seconds',b.seconds,'intervals',coalesce((
      select jsonb_agg(jsonb_build_object('start',s.started_at,'end',s.ended_at) order by s.started_at)
      from public.study_intervals s where s.user_id=actor and s.session_id=b.id and s.ended_at>s.started_at
    ),'[]'::jsonb)) order by b.id),'[]'::jsonb) into page from batch b;
  if jsonb_array_length(page)=40 then next_id:=(page->39->>'id')::uuid;end if;
  return jsonb_build_object('ok',true,'records',page,'next',next_id);
end $$;
revoke all on function private.exchange_study_time(text,jsonb) from public,anon,authenticated;
grant execute on function private.exchange_study_time(text,jsonb) to service_role;
create function public.yks_exchange_study_time(p_hash text,p_body jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.exchange_study_time(p_hash,p_body);
$$;
revoke all on function public.yks_exchange_study_time(text,jsonb) from public,anon,authenticated;
grant execute on function public.yks_exchange_study_time(text,jsonb) to service_role;
