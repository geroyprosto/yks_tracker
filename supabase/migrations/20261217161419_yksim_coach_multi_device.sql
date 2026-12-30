-- One encrypted snapshot per account, one independently revocable grant per installation.
-- Retain the existing RPC signatures for Android 2.0/2.1 and older desktop versions.
lock table private.coach_devices in share row exclusive mode;

create table private.coach_clients (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references private.coach_devices(user_id) on delete cascade,
 device_digest text not null unique check (device_digest ~ '^[a-f0-9]{64}$'),
 calendar_digest text unique check (calendar_digest ~ '^[a-f0-9]{64}$' and calendar_digest<>device_digest),
 paired_at timestamptz default clock_timestamp()
);
create index coach_clients_owner on private.coach_clients(user_id);
alter table private.coach_clients enable row level security;
revoke all on private.coach_clients from public,anon,authenticated,service_role;

-- A previous pairing has no recorded pairing date. Never infer consent from a pending code.
insert into private.coach_clients(user_id,device_digest,calendar_digest,paired_at)
 select user_id,phone_digest,calendar_digest,null
 from private.coach_devices where phone_digest is not null;
do $validate$
begin
 if exists (
   select 1 from private.coach_devices d
   where (d.phone_digest is not null or d.calendar_digest is not null)
   and not exists (select 1 from private.coach_clients c where c.user_id=d.user_id
     and c.device_digest=d.phone_digest and c.calendar_digest is not distinct from d.calendar_digest)
 ) then raise exception 'Pairing migration incomplete'; end if;
end $validate$;
-- Keep the columns for compatibility. Only the per-device grants are authoritative now.
update private.coach_devices set phone_digest=null,calendar_digest=null where phone_digest is not null;

create or replace function private.coach_relay(credential text, msg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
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
   return jsonb_build_object('ok',true,'wrapped',link.wrapped,'epoch',link.epoch,'clientId',client_id);
 end if;
 -- Check membership again after the per-owner lock in case a revocation won the race.
 if not desktop then
   select id into client_id from private.coach_clients where user_id=u and device_digest=proof;
   if not found then return denied; end if;
 end if;
 if desktop and op='revoke-device' then
   delete from private.coach_clients where user_id=u and id::text=msg->>'id';
   if not found then return denied; end if;
   return jsonb_build_object('ok',true);
 end if;
 if desktop and op='revoke' then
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
   return jsonb_build_object('ok',true,'revision',link.revision);
 end if;
 if link.user_id is null then
   if desktop and op='pull' then return '{"ok":true,"empty":true}'; end if;
   return denied;
 end if;
 if op='pull' then
   if desktop then
     select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'pairedAt',c.paired_at,'calendar',c.calendar_digest is not null)
       order by c.paired_at nulls first,c.id),'[]'::jsonb) into devices
       from private.coach_clients c where c.user_id=u;
   end if;
   return jsonb_build_object('ok',true,'epoch',link.epoch,'paired',case when desktop then jsonb_array_length(devices)>0 else true end,
     'revision',link.revision,'packet',case when link.revision=(msg->>'revision')::integer and link.epoch::text=msg->>'epoch' then null else link.packet end)
    || case when desktop then jsonb_build_object('devices',devices,'invitationPending',
         link.invitation is not null and coalesce(link.expires_at>clock_timestamp(),false))
       else jsonb_build_object('clientId',client_id) end;
 elsif op='put' and link.epoch::text=msg->>'epoch' then
   box:=msg->>'packet';
   if coalesce(length(box),0) not between 40 and 8388608 then return denied; end if;
   if link.revision is distinct from (msg->>'revision')::integer then return '{"ok":false,"code":"stale"}'; end if;
   update private.coach_devices set packet=box,revision=revision+1,changed_at=now() where user_id=u;
   return jsonb_build_object('ok',true,'revision',link.revision+1);
 end if;
 return denied;
end $$;

create or replace function private.coach_calendar_owner(p_hash text)
returns uuid language sql stable security definer set search_path='' as $$
 select d.user_id from private.coach_clients d
 join public.owner_allowlist o on o.user_id=d.user_id
 join public.classroom_accounts a on a.id=d.user_id
 where d.calendar_digest=p_hash
 and a.role='student' and a.status='approved' and exists(
    select 1 from private.time_devices t where t.kind='desktop' and t.user_id=d.user_id and t.calendar_read_hash is not null)
$$;
