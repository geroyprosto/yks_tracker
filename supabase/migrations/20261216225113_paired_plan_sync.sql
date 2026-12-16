-- Paired plan devices. A watch/time token is never accepted as a plan credential.
create table private.plan_links(
  user_id uuid primary key references auth.users(id) on delete cascade,
  desktop_hash text not null unique check(desktop_hash ~ '^[0-9a-f]{64}$'),
  phone_hash text unique check(phone_hash ~ '^[0-9a-f]{64}$' and phone_hash<>desktop_hash),
  code_hash text unique check(code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz
);
create table private.plan_receipts(
  user_id uuid not null references auth.users(id) on delete cascade, request_id uuid not null,
  fingerprint text not null, receipt jsonb not null, created_at timestamptz not null default now(),
  primary key(user_id,request_id)
);
alter table private.plan_links enable row level security;
alter table private.plan_receipts enable row level security;
revoke all on private.plan_links,private.plan_receipts from public,anon,authenticated,service_role;

-- Only invoked by the capability-checked gateway below. Never accept a client user_id.
create function private.save_plan_change(actor uuid, device text, change jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  rid uuid:=(change->>'request')::uuid; tid uuid:=(change->>'id')::uuid;
  base int:=(change->>'base')::int; body jsonb:=change->'task';
  previous public.tasks; item public.tasks; saved private.plan_receipts; result jsonb;
  action_name text; stamp timestamptz:=clock_timestamp();
begin
  select * into saved from private.plan_receipts where user_id=actor and request_id=rid;
  if found then
    if saved.fingerprint<>md5(change::text) then raise exception 'REQUEST_CONFLICT'; end if;
    return saved.receipt;
  end if;
  if tid is null or rid is null or base is null or base<0 or body is null
    or (device='phone' and (body='null'::jsonb or (base>0 and body-'progress'<>'{}'::jsonb)))
    then raise exception 'INVALID_CHANGE'; end if;
  select * into previous from public.tasks where user_id=actor and id=tid for update;
  if coalesce(previous.revision,0)<>base or
    (base=0 and exists(select 1 from public.audit_log where user_id=actor and entity_id=tid
       and entity='task' and action in ('task.delete','task.expire'))) then
    return jsonb_build_object('id',tid,'conflict',true);
  end if;
  if body='null'::jsonb then
    if base=0 then raise exception 'INVALID_DELETE'; end if;
    action_name:='task.delete';
    update public.study_sessions set task_id=null,revision=revision+1 where user_id=actor and task_id=tid;
    update private.topic_review_stages set status='skipped_past',task_id=null,updated_at=stamp
      where user_id=actor and task_id=tid;
    delete from public.tasks where user_id=actor and id=tid;
  else
    if jsonb_typeof(body)<>'object' or body ?| array['user_id','id','revision','created_at','updated_at']
      then raise exception 'INVALID_FIELDS'; end if;
    if base=0 then
      action_name:='task.create';
      insert into public.tasks(id,user_id,title,plan_date,position)
      values(tid,actor,body->>'title',(body->>'plan_date')::date,
        coalesce((select max(position)+1 from public.tasks where user_id=actor and plan_date=(body->>'plan_date')::date),0))
      returning * into item;
    else
      action_name:='task.update';
      item:=previous;
    end if;
    select * into item from jsonb_populate_record(item,body);
    if jsonb_array_length(item.steps)>0 then
      if body?'progress' and not body?'steps' then
        select jsonb_agg(s||jsonb_build_object('completed',item.progress=1) order by ord) into item.steps
        from jsonb_array_elements(item.steps) with ordinality e(s,ord);
      end if;
      select avg((s->>'completed')::boolean::int) into item.progress from jsonb_array_elements(item.steps) s;
    end if;
    if not exists(select 1 from public.topics where user_id=actor and id=item.topic_id) then item.topic_id:=null; end if;
    if not exists(select 1 from public.education_courses where user_id=actor and id=item.course_id) then item.course_id:=null; end if;
    update public.tasks set title=item.title,plan_date=item.plan_date,exam=item.exam,subject=item.subject,
       topic_id=item.topic_id,course_id=item.course_id,resource=item.resource,completion_criteria=item.completion_criteria,
       planned_minutes=item.planned_minutes,difficulty=item.difficulty,progress=item.progress,weight_override=item.weight_override,
       priority=item.priority,position=item.position,study_type=item.study_type,steps=item.steps,
       revision=base+1,updated_at=stamp where id=tid and user_id=actor returning * into item;
    perform private.snapshot_day(actor,item.plan_date);
  end if;
  if previous.plan_date is not null and previous.plan_date is distinct from item.plan_date then
    perform private.snapshot_day(actor,previous.plan_date);
  end if;
  insert into public.audit_log(user_id,entity,entity_id,action,old_value,new_value,source)
    values(actor,'task',tid,action_name,to_jsonb(previous),to_jsonb(item),device);
  result:=jsonb_build_object('id',tid,'revision',coalesce(item.revision,0));
  insert into private.plan_receipts(user_id,request_id,fingerprint,receipt) values(actor,rid,md5(change::text),result);
  return result;
end $$;
revoke all on function private.save_plan_change(uuid,text,jsonb) from public,anon,authenticated,service_role;

create function private.exchange_plan(p_hash text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid; device text; op text:=p_body->>'op'; link private.plan_links;
  today_date date:=(now() at time zone 'Europe/Istanbul')::date;
  replies jsonb:='[]'::jsonb; row_change jsonb; rows_json jsonb; day_seconds jsonb;
  denied constant jsonb:='{"ok":false,"code":"denied"}';
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return denied; end if;
  if op='pair' then
    select * into link from private.plan_links where code_hash=p_body->>'codeHash'
      and expires_at>clock_timestamp() for update;
  else
    select * into link from private.plan_links where desktop_hash=p_hash or phone_hash=p_hash for update;
  end if;
  if link.user_id is null or not exists(
    select 1 from private.time_devices d join public.owner_allowlist o on o.user_id=d.user_id
      join public.classroom_accounts a on a.id=d.user_id and a.status='approved' and a.role='student'
      where d.kind='desktop' and d.user_id=link.user_id and d.token_hash<>p_hash
  ) or exists(select 1 from private.time_devices where token_hash=p_hash or calendar_read_hash=p_hash)
    then return denied; end if;
  actor:=link.user_id;
  device:=case when link.desktop_hash=p_hash then 'desktop' else 'phone' end;
  if op='pair' and device='phone' then
    update private.plan_links set phone_hash=p_hash,code_hash=null,expires_at=null where user_id=actor;
    return jsonb_build_object('ok',true);
  elsif op='issue' and device='desktop' then
    update private.plan_links set code_hash=p_body->>'codeHash',expires_at=clock_timestamp()+interval '10 minutes'
      where user_id=actor;
    return jsonb_build_object('ok',true);
  elsif op='revoke' and device='desktop' then
    update private.plan_links set phone_hash=null,code_hash=null,expires_at=null where user_id=actor;
    return jsonb_build_object('ok',true);
  elsif op='save' and jsonb_typeof(p_body->'changes')='array' and jsonb_array_length(p_body->'changes') between 1 and 50 then
    perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
    for row_change in select value from jsonb_array_elements(p_body->'changes') loop
      replies:=replies||jsonb_build_array(private.save_plan_change(actor,device,row_change));
    end loop;
    return jsonb_build_object('ok',true,'receipts',replies);
  elsif op='open' then
    -- A snapshot is read only on launch or explicit refresh. It cannot remove data by omission.
    select coalesce(jsonb_agg(to_jsonb(t)-'user_id'-'notes' order by plan_date,position,created_at,id),'[]')
      into rows_json from public.tasks t where t.user_id=actor and
        (device='desktop' or t.plan_date between today_date-14 and today_date+42);
    if device='phone' then
      select jsonb_object_agg(d,secs) into day_seconds from (
        select d,coalesce((select sum(extract(epoch from least(i.ended_at,b)-greatest(i.started_at,a)))
           from public.study_intervals i join public.study_sessions s on s.id=i.session_id and s.user_id=i.user_id
           where i.user_id=actor and s.status='finished' and i.started_at<b and i.ended_at>a),0)::int
           +coalesce((select sum(duration_seconds) from public.manual_study_entries
             where user_id=actor and study_date=d),0) secs from (
          select today_date-n d,(today_date-n)::timestamp at time zone 'Europe/Istanbul' a,
            (today_date-n+1)::timestamp at time zone 'Europe/Istanbul' b from generate_series(0,14) n
        ) bounds
      ) days;
    end if;
    return jsonb_build_object('ok',true,'tasks',rows_json,'today',today_date,'study',day_seconds,
      'goals',(select weekday_targets from public.profiles where user_id=actor),
      'removed',case when device='desktop' then (select coalesce(jsonb_agg(distinct entity_id),'[]') from public.audit_log
        where user_id=actor and entity='task' and action='task.delete' and entity_id is not null) else '[]'::jsonb end);
  end if;
  return denied;
end $$;
revoke all on function private.exchange_plan(text,jsonb) from public,anon,authenticated;
grant execute on function private.exchange_plan(text,jsonb) to service_role;
create function public.yks_exchange_plan(p_hash text,p_body jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.exchange_plan(p_hash,p_body)
$$;
revoke all on function public.yks_exchange_plan(text,jsonb) from public,anon,authenticated;
grant execute on function public.yks_exchange_plan(text,jsonb) to service_role;
