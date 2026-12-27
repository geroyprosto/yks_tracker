-- A single atomic, latest-only copy of the Windows study projection.
-- No changes to the live task, timer, exam or profile tables.
create table private.desktop_study_snapshot (
  user_id uuid primary key references auth.users(id) on delete cascade,
  snapshot_id uuid not null,
  captured_at timestamptz not null,
  synced_at timestamptz not null,
  counts jsonb not null,
  payload jsonb not null check (jsonb_typeof(payload)='object')
);
alter table private.desktop_study_snapshot enable row level security;
revoke all on private.desktop_study_snapshot from public,anon,authenticated,service_role;

create function private.store_desktop_report(p_hash text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $body$
declare
  actor uuid;
  sid uuid;
  stamp timestamptz;
  receipt timestamptz;
  doc jsonb := p_body->'data';
  counts_json jsonb := '{}'::jsonb;
  sections text[] := array['study','tasks','topics','topic_history','practice','exams','days'];
  fields text[];
  part text;
  blocked constant jsonb := '{"ok":false,"code":"denied"}';
begin
  select d.user_id into actor from private.time_devices d
    join public.owner_allowlist o on o.user_id=d.user_id
    join public.classroom_accounts c on c.id=d.user_id
    where d.token_hash=p_hash and d.kind='desktop' and c.role='student' and c.status='approved';
  if not found then return blocked; end if;
  if p_body='{"check":true}'::jsonb then return '{"ok":true}'; end if;
  if (p_body->>'version') is distinct from '1' or jsonb_typeof(doc) is distinct from 'object'
    or (doc-sections)<>'{}'::jsonb or octet_length(doc::text)>20000000 then return blocked; end if;
  sid:=(p_body->>'snapshot_id')::uuid;
  stamp:=(p_body->>'captured_at')::timestamptz;
  if sid is null or stamp is null or stamp>now()+interval '5 minutes' or stamp<now()-interval '1 day' then return blocked; end if;

  foreach part in array sections loop
    if jsonb_typeof(doc->part) is distinct from 'array' then return blocked; end if;
    fields:=case part
      when 'study' then array['id','date','kind','seconds','source','exam','subject','study_type','task_id','topic_id']
      when 'tasks' then array['id','date','title','exam','subject','topic_id','priority','study_type','planned_minutes','progress','expired','revision','steps']
      when 'topics' then array['id','exam','subject','name','parent_id','mastery','review_requested','revision']
      when 'topic_history' then array['id','topic_id','date','changed_at','old_mastery','new_mastery']
      when 'practice' then array['id','date','exam','subject','question_count','test_count']
      when 'exams' then array['id','date','format_code','name','publisher','duration_minutes','total_net','score','rank','results']
      when 'days' then array['id','date','kind'] end;
    if exists(select 1 from jsonb_array_elements(doc->part) e(r)
      where jsonb_typeof(r)<>'object' or (r-fields)<>'{}'::jsonb or not (r ?& fields)
       or r->>'id' is null or (part<>'topics' and r->>'date' is null)) then return blocked; end if;
    counts_json := counts_json || jsonb_build_object(part,jsonb_array_length(doc->part));
  end loop;
  if exists(select 1 from jsonb_array_elements(doc->'tasks') t(row_data),
         lateral jsonb_array_elements(row_data->'steps') e(v)
         where jsonb_typeof(v)<>'object' or v-array['title','completed']<>'{}'::jsonb)
     or exists(select 1 from jsonb_array_elements(doc->'exams') x(row_data),
         lateral jsonb_array_elements(row_data->'results') e(v)
         where jsonb_typeof(v)<>'object' or v-array['section_key','correct','wrong','blank','net']<>'{}'::jsonb)
  then return blocked; end if;
  -- A missing/empty profile after a failed initialization must not erase a good report.
  if jsonb_array_length(doc->'topics')=0 and exists(
    select 1 from private.desktop_study_snapshot where user_id=actor and (counts->>'topics')::int>0
  ) then return blocked; end if;

  insert into private.desktop_study_snapshot as old(user_id,snapshot_id,captured_at,synced_at,counts,payload)
    values(actor,sid,stamp,clock_timestamp(),counts_json,doc)
    on conflict(user_id) do update
    set snapshot_id=excluded.snapshot_id,captured_at=excluded.captured_at,synced_at=excluded.synced_at,
        counts=excluded.counts,payload=excluded.payload
    where old.captured_at<excluded.captured_at and old.snapshot_id<>excluded.snapshot_id
    returning synced_at into receipt;
  if not found then
    select synced_at into receipt from private.desktop_study_snapshot
     where user_id=actor and snapshot_id=sid and captured_at=stamp and payload=doc;
    if not found then return '{"ok":false,"code":"stale"}'; end if;
  end if;
  return jsonb_build_object('ok',true,'snapshot_id',sid,'synced_at',receipt);
end
$body$;

create function private.read_desktop_study(p_user_id uuid,p_filters jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $body$
declare
  snap private.desktop_study_snapshot%rowtype;
  part text := coalesce(p_filters->>'section','status');
  since date := (p_filters->>'from_date')::date;
  until_day date := (p_filters->>'to_date')::date;
  n int := coalesce((p_filters->>'limit')::int,25);
  pos int := coalesce((p_filters->>'offset')::int,0);
  total bigint;
  page jsonb;
  meta jsonb := '{"source":"yksim_desktop","available":false}';
begin
  if not exists(select 1 from public.owner_allowlist o join public.classroom_accounts c on c.id=o.user_id
      where o.user_id=p_user_id and c.role='student' and c.status='approved')
    or not exists (select 1 from private.time_devices where user_id=p_user_id and kind='desktop')
    then return meta||'{"code":"denied"}'::jsonb; end if;
  if part not in ('status','study','tasks','topics','topic_history','practice','exams','days')
    or n not between 1 and 100 or pos not between 0 and 2147483547 or since>until_day
    then return meta||'{"code":"invalid"}'::jsonb; end if;
  select * into snap from private.desktop_study_snapshot where user_id=p_user_id;
  if not found then return meta||'{"code":"not_synced"}'::jsonb; end if;
  if (p_filters->>'snapshot_id')::uuid<>snap.snapshot_id then
    return meta||'{"code":"snapshot_changed"}'::jsonb;
  end if;
  meta:=meta||jsonb_build_object('available',true,'section',part,'snapshot_id',snap.snapshot_id,
    'captured_at',snap.captured_at,'synced_at',snap.synced_at,'counts',snap.counts,'timezone','Europe/Istanbul');
  if part='status' then return meta; end if;
  with filtered as (
    select val,row_number() over(order by ord) as idx
    from jsonb_array_elements(snap.payload->part) with ordinality e(val,ord)
    where part='topics' or ((since is null or (val->>'date')::date>=since)
      and (until_day is null or (val->>'date')::date<=until_day))
  )
  select count(*),coalesce(jsonb_agg(val order by idx) filter(where idx>pos and idx<=pos+n),'[]'::jsonb)
    into total,page from filtered;
  return meta||jsonb_build_object('total',total,'rows',page,'next_offset',case when pos+n<total then pos+n end);
end
$body$;

create function public.yks_upload_desktop_report(p_hash text,p_body jsonb)
returns jsonb language sql security invoker set search_path = '' as $fn$
  select private.store_desktop_report(p_hash,p_body);
$fn$;
create function public.mcp_desktop_study_data(p_user_id uuid,p_filters jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $fn$
  select private.read_desktop_study(p_user_id,p_filters);
$fn$;

revoke execute on function private.store_desktop_report(text,jsonb),private.read_desktop_study(uuid,jsonb),
  public.yks_upload_desktop_report(text,jsonb),public.mcp_desktop_study_data(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.store_desktop_report(text,jsonb),private.read_desktop_study(uuid,jsonb),
  public.yks_upload_desktop_report(text,jsonb),public.mcp_desktop_study_data(uuid,jsonb) to service_role;
