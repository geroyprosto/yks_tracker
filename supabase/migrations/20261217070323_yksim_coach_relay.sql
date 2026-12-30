-- Private encrypted native replicas. The old plan-only phone key cannot join this channel.
create table private.coach_devices (
 user_id uuid primary key references auth.users on delete cascade,
 epoch uuid not null, revision integer not null check(revision>0), packet text not null,
 invitation text unique, wrapped text, expires_at timestamptz, phone_digest text unique, calendar_digest text unique, allow_calendar boolean not null default false,
 changed_at timestamptz not null default now()
);
alter table private.coach_devices enable row level security;
revoke all on private.coach_devices from public,anon,authenticated,service_role;
create function private.coach_relay(credential text, msg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid; link private.coach_devices; desktop boolean:=false;
 op text:=msg->>'op'; proof text; box text; denied constant jsonb:='{"ok":false,"code":"denied"}';
begin
 if credential is null or credential !~ '^[a-f0-9]{64}$' or auth.uid() is not null then return denied; end if;
 proof:=encode(sha256(convert_to(credential,'utf8')),'hex');
 if op='pair' then
   select user_id into u from private.coach_devices where invitation=proof and expires_at>clock_timestamp();
 else
   select user_id into u from private.plan_links where desktop_hash=proof;
   desktop:=found;
   if not desktop then select user_id into u from private.coach_devices where phone_digest=proof; end if;
 end if;
 if u is null or not exists(select from private.time_devices d join public.owner_allowlist a using(user_id)
    join public.classroom_accounts c on c.id=d.user_id where d.kind='desktop' and d.user_id=u and c.role='student' and c.status='approved')
 then return denied; end if;
 perform pg_advisory_xact_lock(hashtextextended('coach:'||u,0));
 select * into link from private.coach_devices where user_id=u for update;
 if op='pair' then
   if link.invitation is distinct from proof or link.expires_at<=clock_timestamp()
      or coalesce(msg->>'phone','') !~ '^[a-f0-9]{64}$' then return denied; end if;
   update private.coach_devices set phone_digest=msg->>'phone',calendar_digest=case when link.allow_calendar and msg->>'calendar' ~ '^[a-f0-9]{64}$' and msg->>'calendar'<>msg->>'phone' then msg->>'calendar' end, invitation=null,wrapped=null,expires_at=null where user_id=u;
   return jsonb_build_object('ok',true,'wrapped',link.wrapped,'epoch',link.epoch);
 end if;
 if not desktop and link.phone_digest is distinct from proof then return denied; end if;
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
   return jsonb_build_object('ok',true,'epoch',link.epoch,'paired',link.phone_digest is not null,'revision',link.revision,
     'packet',case when link.revision=(msg->>'revision')::integer and link.epoch::text=msg->>'epoch' then null else link.packet end);
 elsif op='put' and link.epoch::text=msg->>'epoch' then
   box:=msg->>'packet';
   if coalesce(length(box),0) not between 40 and 8388608 then return denied; end if;
   if link.revision is distinct from (msg->>'revision')::integer then return '{"ok":false,"code":"stale"}'; end if;
   update private.coach_devices set packet=box,revision=revision+1,changed_at=now() where user_id=u;
   return jsonb_build_object('ok',true,'revision',link.revision+1);
 end if;
 return denied;
end $$;
revoke all on function private.coach_relay(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.coach_relay(text,jsonb) to anon;
create function public.yks_koc_sync(credential text,msg jsonb) returns jsonb language sql security invoker set search_path=''
 return private.coach_relay(credential,msg);
revoke all on function public.yks_koc_sync(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.yks_koc_sync(text,jsonb) to anon;

-- Public reads are limited to one developer-signed UI archive. There are no user records here.
create table public.yks_koc_channel (
 channel text primary key check(channel='stable-v2'), version integer not null check(version>=1),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'), signature text not null, archive text not null check(length(archive)<=8388608)
);
alter table public.yks_koc_channel enable row level security;
revoke all on public.yks_koc_channel from public,anon,authenticated;
grant select on public.yks_koc_channel to anon;
grant select,insert,update on public.yks_koc_channel to service_role;
create policy signed_client_code on public.yks_koc_channel for select to anon using (channel='stable-v2');



-- The existing service-only calendar endpoint projects today's events. Only an explicit opt-in
-- at pairing authorizes a separate phone credential. Neither plan nor replica keys work here.
create function private.coach_calendar_owner(p_hash text)
returns uuid language sql stable security definer set search_path='' as $$
 select d.user_id from private.coach_devices d
 join public.owner_allowlist o on o.user_id=d.user_id
 join public.classroom_accounts a on a.id=d.user_id
 where d.calendar_digest=p_hash and d.phone_digest is not null
 and a.role='student' and a.status='approved' and exists(
    select 1 from private.time_devices t where t.kind='desktop' and t.user_id=d.user_id and t.calendar_read_hash is not null)
$$;
revoke all on function private.coach_calendar_owner(text) from public,anon,authenticated;
grant execute on function private.coach_calendar_owner(text) to service_role;
create or replace function public.yks_desktop_calendar_owner(p_hash text)
returns uuid language sql stable security invoker set search_path='' as $$
 select coalesce(private.desktop_calendar_owner(p_hash),private.coach_calendar_owner(p_hash))
$$;
revoke all on function public.yks_desktop_calendar_owner(text) from public,anon,authenticated;
grant execute on function public.yks_desktop_calendar_owner(text) to service_role;
