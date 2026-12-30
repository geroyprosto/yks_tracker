-- A checkpoint keeps the previous encryption envelope. Only devices holding
-- the pairing secret can open it or apply a contiguous set of sealed changes.
create table private.coach_heads (
 user_id uuid primary key references private.coach_devices(user_id) on delete cascade,
 base_revision integer not null check (base_revision>0),
 topic uuid not null default gen_random_uuid(),
 need_checkpoint boolean not null default false,
 web_seq bigint not null default 0
);
create table private.coach_deltas (
 user_id uuid not null references private.coach_heads(user_id) on delete cascade,
 revision integer not null check(revision>0),
 packet text not null check(length(packet) between 40 and 1048576),
 primary key(user_id,revision)
);
-- Coalesce changes per key. Authoritative data stays in the existing tables.
create table private.coach_web_pending (
 user_id uuid not null references private.coach_heads(user_id) on delete cascade,
 kind text not null check(kind in ('task','timer','manual')),
 id uuid not null,
 removed boolean not null default false,
 primary key(user_id,kind,id)
);
alter table private.coach_heads enable row level security;
alter table private.coach_deltas enable row level security;
alter table private.coach_web_pending enable row level security;
revoke all on private.coach_heads,private.coach_deltas,private.coach_web_pending from public,anon,authenticated,service_role;

-- The only broadcast is a content-free invalidation. This random topic is
-- rotated on revocation. Every read still needs an independently checked credential.
create function private.coach_wake(u uuid) returns void language plpgsql security definer set search_path='' as $$
declare channel text;
begin
 if current_setting('yksim.coach_notice',true)=u::text then return;end if;
 select 'koc-'||topic::text into channel from private.coach_heads where user_id=u;
 if channel is null then return;end if;
 perform set_config('yksim.coach_notice',u::text,true);
 perform realtime.send('{}'::jsonb,'changed',channel,false);
exception when others then
 -- Realtime outages do not roll back the durable queue. Reconnect uses a cursor.
 return;
end $$;
revoke all on function private.coach_wake(uuid) from public,anon,authenticated,service_role;

create function private.coach_topic() returns text language sql stable security definer set search_path='' as $$
 select 'koc-'||h.topic::text from private.coach_heads h join public.owner_allowlist o using(user_id)
  join public.classroom_accounts c on c.id=h.user_id
 where h.user_id=auth.uid() and private.is_browser_session() and c.role='student' and c.status='approved'
$$;
revoke all on function private.coach_topic() from public,anon,authenticated,service_role;
grant execute on function private.coach_topic() to authenticated;
create function public.yks_live_topic() returns text language sql stable security invoker set search_path=''
 return private.coach_topic();
revoke all on function public.yks_live_topic() from public,anon,authenticated,service_role;
grant execute on function public.yks_live_topic() to authenticated;

create function private.coach_web_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid; k text; rid uuid; removed boolean:=tg_op='DELETE';
begin
 if removed then u:=old.user_id;rid:=old.id;else u:=new.user_id;rid:=new.id;end if;
 if tg_table_name='tasks' then k:='task';
 elsif tg_table_name='study_sessions' then
   -- A timer is published only on completion. Never exchange active or paused intervals.
   if removed or new.status<>'finished' or new.accumulated_seconds<=0 then return null;end if;
   if tg_op='UPDATE' and old.status='finished' then return null;end if;
   k:='timer';
 else
   if removed or tg_op='UPDATE' then return null;end if;
   k:='manual';
 end if;
 update private.coach_heads set web_seq=web_seq+1 where user_id=u;
 if not found then return null;end if;
 insert into private.coach_web_pending as p(user_id,kind,id,removed) values(u,k,rid,removed)
    on conflict(user_id,kind,id) do update set removed=excluded.removed;
 perform private.coach_wake(u);
 return null;
end $$;
revoke all on function private.coach_web_changed() from public,anon,authenticated,service_role;
create trigger yks_coach_task after insert or update or delete on public.tasks for each row execute function private.coach_web_changed();
create trigger yks_coach_timer after insert or update of status on public.study_sessions for each row execute function private.coach_web_changed();
create trigger yks_coach_manual after insert on public.manual_study_entries for each row execute function private.coach_web_changed();

-- Seed an existing pairing exactly once. Absence does not mean deletion.
create function private.coach_seed(u uuid,rev integer) returns void language plpgsql security definer set search_path='' as $$
begin
 insert into private.coach_heads(user_id,base_revision) values(u,rev) on conflict do nothing;
 if not found then return;end if;
 insert into private.coach_web_pending(user_id,kind,id)
 select user_id,'task',id from public.tasks where user_id=u
 union all select user_id,'timer',id from public.study_sessions where user_id=u and status='finished' and accumulated_seconds>0
 union all select user_id,'manual',id from public.manual_study_entries where user_id=u
 on conflict do nothing;
end $$;
revoke all on function private.coach_seed(uuid,integer) from public,anon,authenticated,service_role;
do $$declare item record;begin
 for item in select user_id,revision from private.coach_devices loop perform private.coach_seed(item.user_id,item.revision);end loop;
end $$;

-- Whitelist exactly the same plan fields as the existing plan exchange.
-- For finished durations, project only IDs and time boundaries. The app keeps
-- its original title, subject, notes, course and personal information locally.
create function private.coach_projection(u uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with keys as materialized (select * from private.coach_web_pending where user_id=u),
 plans as (
   select t.id,t.title,t.plan_date,t.exam,t.subject,t.topic_id,t.course_id,t.resource,t.completion_criteria,
      t.planned_minutes,t.difficulty,t.progress,t.weight_override,t.priority,t.position,t.study_type,t.steps,
      t.revision,t.created_at,t.updated_at
   from keys k join public.tasks t on t.user_id=u and t.id=k.id where k.kind='task' and not k.removed
 ),
 durations as (
   select s.id, jsonb_build_object('id',s.id,'kind','timer','source',coalesce(i.source,'web'),
      'start',s.started_at,'end',s.finished_at,'seconds',s.accumulated_seconds,
      'intervals',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'start',r.started_at,'end',r.ended_at,
               'recorded',r.classroom_recorded_at) order by r.started_at,r.id),'[]'::jsonb)
          from public.study_intervals r where r.user_id=u and r.session_id=s.id and r.ended_at>r.started_at)) as item
     from keys k join public.study_sessions s on s.user_id=u and s.id=k.id
     left join private.time_imports i on i.user_id=u and i.record_id=s.id
     where k.kind='timer' and s.status='finished' and s.accumulated_seconds>0
   union all
   select m.id, jsonb_build_object('id',m.id,'kind','manual','source',coalesce(i.source,'web'),
      'start',m.study_date,'seconds',m.duration_seconds,'created',m.created_at)
     from keys k join public.manual_study_entries m on m.user_id=u and m.id=k.id
     left join private.time_imports i on i.user_id=u and i.record_id=m.id where k.kind='manual'
 )
 select case when exists(select 1 from keys) then jsonb_build_object(
  'tasks',coalesce((select jsonb_agg(to_jsonb(p) order by id) from plans p),'[]'::jsonb),
  'removed',coalesce((select jsonb_agg(id order by id) from keys where kind='task' and removed),'[]'::jsonb),
  'times',coalesce((select jsonb_agg(item order by id) from durations),'[]'::jsonb)) end
$$;
revoke all on function private.coach_projection(uuid) from public,anon,authenticated,service_role;

-- Scoreboard changes should wake an already open app even if no plan changed.
-- Restrict live-status changes to actual transitions, not every heartbeat.
create function private.coach_score_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then perform private.coach_wake(old.owner);
 else perform private.coach_wake(new.owner);end if;
 return null;
end $$;
revoke all on function private.coach_score_changed() from public,anon,authenticated,service_role;
do $$begin
 if to_regclass('private.sibling_span') is not null then
   create trigger yks_live_span after insert or update or delete on private.sibling_span
     for each row execute function private.coach_score_changed();
   create trigger yks_live_goal after insert or update or delete on private.sibling_goal
     for each row execute function private.coach_score_changed();
   create trigger yks_live_room after insert or update of settings or delete on private.sibling_room
     for each row execute function private.coach_score_changed();
   create trigger yks_live_score after update of live on private.sibling_device
     for each row when (old.live is distinct from new.live) execute function private.coach_score_changed();
 end if;
end $$;

-- Called under the owner locks and the joint web/replica compare-and-set.
-- Only explicit commands are submitted. The existing validation, audit,
-- deduplication, classroom and immutable-duration triggers remain in effect.
create function private.coach_project_writes(u uuid,plans jsonb,times jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
 change jsonb; result jsonb; batch jsonb; time_key text; old_rev int; conflict boolean:=false;
 task_id uuid; body jsonb; total integer; i integer;
 allowed constant text[]:=array['title','plan_date','exam','subject','topic_id','course_id','resource','completion_criteria',
  'planned_minutes','difficulty','progress','weight_override','priority','position','study_type','steps'];
begin
 if jsonb_typeof(plans) is distinct from 'array' or jsonb_typeof(times) is distinct from 'array'
  or jsonb_array_length(plans)>4000 or jsonb_array_length(times)>4000 then raise exception 'invalid projection';end if;
 for change in select value from jsonb_array_elements(plans) loop
   task_id:=(change->>'id')::uuid;body:=change->'task';
   if task_id is null or body is null or (body<>'null'::jsonb and (jsonb_typeof(body)<>'object' or body-allowed<>'{}'::jsonb))
      or jsonb_typeof(change->'create') is distinct from 'boolean' then raise exception 'invalid task';end if;
   select revision into old_rev from public.tasks where user_id=u and id=task_id for update;
   if not found then
     if body='null'::jsonb then continue;end if;
     old_rev:=0;
     if body->>'progress'='1' then
       select coalesce((select case when action='task.expire' then (old_value->>'revision')::int else 0 end
         from public.audit_log where user_id=u and entity='task' and entity_id=task_id
          and action in ('task.expire','task.delete') order by occurred_at desc limit 1),0) into old_rev;
     end if;
     if old_rev=0 and not (change->>'create')::boolean then conflict:=true;continue;end if;
   elsif (change->>'create')::boolean then
     -- A software retry must never replace an unrelated existing task.
     conflict:=true;continue;
   end if;
   result:=private.save_plan_change(u,'desktop',jsonb_build_object('id',task_id,'request',change->>'request',
      'base',old_rev,'task',body));
   if result->>'conflict'='true' then conflict:=true;end if;
 end loop;
 total:=jsonb_array_length(times);
 if total>0 then
   select token_hash into strict time_key from private.time_devices where user_id=u and kind='desktop';
   for i in 0..((total-1)/40) loop
     select jsonb_agg(x.v order by x.n) into batch
      from jsonb_array_elements(times) with ordinality x(v,n) where x.n>i*40 and x.n<=i*40+40;
     result:=private.exchange_study_time(time_key,jsonb_build_object('op','push','records',batch));
     if (result->>'ok') is distinct from 'true' then raise exception 'duration rejected';end if;
   end loop;
 end if;
 return conflict;
end $$;
revoke all on function private.coach_project_writes(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.coach_relay(credential text, msg jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 h private.coach_heads; modern boolean:=coalesce(msg->>'v'='3',false);
 received integer; reset boolean; packets jsonb; checkpoint boolean; change_bytes bigint;
 is_ack boolean; is_delta boolean; conflict boolean:=false; reply jsonb;
 u uuid; link private.coach_devices; desktop boolean:=false; client_id uuid; devices jsonb;
 op text:=msg->>'op'; proof text; box text; denied constant jsonb:='{"ok":false,"code":"denied"}';
begin
 if credential is null or credential !~ '^[a-f0-9]{64}$' or auth.uid() is not null then return denied; end if;
 proof:=encode(sha256(convert_to(credential,'utf8')),'hex');
 if op='pair' then
   select user_id into u from private.coach_devices where invitation=proof and expires_at>clock_timestamp();
 else
   select user_id into u from private.plan_links where desktop_hash=proof;
   desktop:=found;
   if not desktop then select user_id into u from private.coach_clients where device_digest=proof; end if;
 end if;
 if u is null or not exists(select from private.time_devices d join public.owner_allowlist a using(user_id)
    join public.classroom_accounts c on c.id=d.user_id where d.kind='desktop' and d.user_id=u and c.role='student' and c.status='approved')
 then return denied; end if;
 perform pg_advisory_xact_lock(hashtextextended('coach:'||u,0));
 select * into link from private.coach_devices where user_id=u for update;
 if op='pair' then
   if link.invitation is distinct from proof or link.wrapped is null or link.expires_at is null or link.expires_at<=clock_timestamp()
      or coalesce(msg->>'phone','') !~ '^[a-f0-9]{64}$' then return denied; end if;
   insert into private.coach_clients(user_id,device_digest,calendar_digest)
    values(u,msg->>'phone',case when link.allow_calendar and msg->>'calendar' ~ '^[a-f0-9]{64}$'
      and msg->>'calendar'<>msg->>'phone' then msg->>'calendar' end)
    on conflict do nothing returning id into client_id;
   if not found then return denied; end if;
   update private.coach_devices set invitation=null,wrapped=null,expires_at=null,allow_calendar=false where user_id=u;
   perform private.coach_wake(u);
   return jsonb_build_object('ok',true,'wrapped',link.wrapped,'epoch',link.epoch,'clientId',client_id);
 end if;
 -- Check membership again after the per-owner lock in case a revocation won the race.
 if desktop and not exists(select 1 from private.plan_links where user_id=u and desktop_hash=proof) then return denied;end if;
 if not desktop then
   select id into client_id from private.coach_clients where user_id=u and device_digest=proof;
   if not found then return denied; end if;
 end if;
 if desktop and op='revoke-device' then
   delete from private.coach_clients where user_id=u and id::text=msg->>'id';
   if not found then return denied; end if;
   perform private.coach_wake(u);
   update private.coach_heads set topic=gen_random_uuid() where user_id=u;
   return jsonb_build_object('ok',true);
 end if;
 if desktop and op='revoke' then
   perform private.coach_wake(u);
   delete from private.coach_devices where user_id=u;
   return jsonb_build_object('ok',true);
 end if;
 if desktop and op='issue' then
   if coalesce(msg->>'invitation','') !~ '^[a-f0-9]{64}$' or coalesce(length(msg->>'wrapped'),0) not between 50 and 2048 then return denied; end if;
   if link.user_id is null then
     box:=msg->>'packet';
     if coalesce(length(box),0) not between 40 and 8388608 then return denied; end if;
     insert into private.coach_devices(user_id,epoch,revision,packet) values(u,(msg->>'epoch')::uuid,1,box);
   elsif link.epoch is distinct from (msg->>'epoch')::uuid then return denied;
   end if;
   update private.coach_devices set allow_calendar=coalesce((msg->>'calendar')::boolean,false),invitation=msg->>'invitation',wrapped=msg->>'wrapped',
      expires_at=clock_timestamp()+interval '10 minutes' where user_id=u returning * into link;
   perform private.coach_seed(u,link.revision);
   perform private.coach_wake(u);
   return jsonb_build_object('ok',true,'revision',link.revision);
 end if;
 if link.user_id is null then
   if desktop and op='pull' then return '{"ok":true,"empty":true}'; end if;
   return denied;
 end if;

 if op not in ('pull','put') or op is null then return denied;end if;
 if not exists(select 1 from private.coach_heads where user_id=u) then perform private.coach_seed(u,link.revision);end if;
 if op='put' and modern then
   -- Same lock order as the web command and watch import paths.
   perform pg_advisory_xact_lock(hashtextextended(u::text,0));
   perform pg_advisory_xact_lock(hashtextextended('yksim.time.'||u::text,0));
 end if;
 select * into strict h from private.coach_heads where user_id=u for update;
 received:=coalesce((msg->>'revision')::int,0);
 if op='pull' then
   if to_regprocedure('private.yks_trim_runs()') is not null then
     begin
       perform private.yks_trim_runs();
     exception when others then null;
     end;
   end if;
   if desktop then
     select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'pairedAt',c.paired_at,'calendar',c.calendar_digest is not null)
        order by c.paired_at nulls first,c.id),'[]'::jsonb) into devices
        from private.coach_clients c where c.user_id=u;
   end if;
   reply:=jsonb_build_object('ok',true,'epoch',link.epoch,'paired',case when desktop then jsonb_array_length(devices)>0 else true end,
     'revision',link.revision)
    || case when desktop then jsonb_build_object('devices',devices,'invitationPending',
         link.invitation is not null and coalesce(link.expires_at>clock_timestamp(),false))
       else jsonb_build_object('clientId',client_id) end;
   if not modern then
     if h.base_revision<link.revision and (received<>link.revision or link.epoch::text is distinct from msg->>'epoch') then
       if not h.need_checkpoint then
         update private.coach_heads set need_checkpoint=true where user_id=u;
         perform private.coach_wake(u);
       end if;
       -- Never present an old snapshot with a newer revision number.
       return '{"ok":false,"code":"upgrade"}';
     end if;
     return reply||jsonb_build_object('packet',case when received=link.revision and link.epoch::text=msg->>'epoch' then null else link.packet end);
   end if;
   reset:=link.epoch::text is distinct from msg->>'epoch' or received<h.base_revision or received>link.revision;
   select coalesce(jsonb_agg(jsonb_build_object('revision',d.revision,'packet',d.packet) order by d.revision)
       filter(where reset or d.revision>received),'[]'::jsonb),coalesce(sum(octet_length(d.packet)),0)
     into packets,change_bytes from private.coach_deltas d where user_id=u;
   checkpoint:=h.need_checkpoint or link.revision-h.base_revision>=64 or change_bytes>=1048576;
   return reply||jsonb_build_object('protocol',3,'baseRevision',h.base_revision,'packet',case when reset then link.packet end,
     'changes',packets,'checkpoint',checkpoint,'topic','koc-'||h.topic::text,
     'webSeq',h.web_seq,'web',private.coach_projection(u));
 end if;
 if link.epoch::text is distinct from msg->>'epoch' then return denied;end if;
 if link.revision<>received or (modern and h.web_seq is distinct from (msg->>'webSeq')::bigint) then
   return '{"ok":false,"code":"stale"}';
 end if;
 is_delta:=modern and msg?'delta';
 is_ack:=modern and coalesce(msg->>'ack'='true',false);
 if (is_delta::int+is_ack::int+(msg?'packet')::int)<>1 then return denied;end if;
 if is_delta then
   box:=msg->>'delta';
   if coalesce(length(box),0) not between 40 and 1048576 then return denied;end if;
   if h.need_checkpoint or link.revision-h.base_revision>=64
     or (select coalesce(sum(octet_length(packet)),0) from private.coach_deltas where user_id=u)>=1048576 then
     return '{"ok":false,"code":"stale"}';end if;
 elsif not is_ack then
   box:=msg->>'packet';
   if coalesce(length(box),0) not between 40 and 8388608 then return denied;end if;
 end if;
 if modern then
   if is_ack and (coalesce(msg->'plans','[]')<>'[]'::jsonb or coalesce(msg->'times','[]')<>'[]'::jsonb)
    then return denied;end if;
   conflict:=private.coach_project_writes(u,coalesce(msg->'plans','[]'),coalesce(msg->'times','[]'));
   -- The head is locked for this transaction. This removes only the
   -- acknowledged keys and our own trigger echoes, never a concurrent write.
   delete from private.coach_web_pending where user_id=u;
 end if;
 if is_ack then return jsonb_build_object('ok',true,'revision',link.revision);end if;
 if is_delta then
   insert into private.coach_deltas(user_id,revision,packet) values(u,link.revision+1,box);
   update private.coach_devices set revision=revision+1,changed_at=now() where user_id=u;
 else
   update private.coach_devices set revision=revision+1,packet=box,changed_at=now() where user_id=u;
   update private.coach_heads set base_revision=link.revision+1,need_checkpoint=false where user_id=u;
   delete from private.coach_deltas where user_id=u;
 end if;
 perform private.coach_wake(u);
 return jsonb_build_object('ok',true,'revision',link.revision+1,'conflict',conflict);
end $function$;
notify pgrst,'reload schema';
