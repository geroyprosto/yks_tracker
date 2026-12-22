-- One private sibling, with independently revocable Android and Windows credentials.
create table private.sibling_room (
  owner uuid primary key references auth.users(id) on delete cascade,
  started date not null,
  settings jsonb not null default '{"me":360,"kid":40,"name":"Kardeşim","alias":"YKSİM","weekly":100,"gift":"Annemden bir sürpriz","bonus":10,"lock":false,"enabled":true}',
  note text not null default '', note_at timestamptz, reply text not null default '', reply_at timestamptz
);
create table private.sibling_device (
  owner uuid references private.sibling_room on delete cascade,
  slot text check(slot in ('android','windows')),
  invite text unique check(invite ~ '^[0-9a-f]{64}$'), expiry timestamptz,
  token text unique check(token ~ '^[0-9a-f]{64}$'),
  seen timestamptz, live boolean not null default false, build int,
  primary key(owner,slot), check((invite is null)=(expiry is null)), check((invite is null)<>(token is null))
);
create table private.sibling_goal(
 owner uuid references private.sibling_room on delete cascade, day date,
 me int not null check(me between 1 and 1440), kid int not null check(kid between 1 and 1440),
 bonus int not null check(bonus between 0 and 500), primary key(owner,day)
);
create table private.sibling_task(
 owner uuid references private.sibling_room on delete cascade, id uuid default gen_random_uuid(),
 day date not null, title text not null check(char_length(title) between 1 and 70), done boolean not null default false,
 created timestamptz not null default now(), primary key(owner,id)
);
create table private.sibling_span(
 owner uuid references private.sibling_room on delete cascade,
 t0 timestamptz, t1 timestamptz not null, check(t1>t0 and t1<=t0+interval '3 hours'),
 primary key(owner,t0)
);
alter table private.sibling_room enable row level security;
alter table private.sibling_goal enable row level security;
alter table private.sibling_span enable row level security;
alter table private.sibling_device enable row level security;
alter table private.sibling_task enable row level security;
revoke all on private.sibling_room,private.sibling_goal,private.sibling_span,private.sibling_task,private.sibling_device from public,anon,authenticated,service_role;

-- Merge simultaneous phone/PC intervals before splitting at local midnight.
-- Target changes are effective today. Older days retain their historical denominator.
create function private.sibling_score(who uuid, stamp timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
with bounds as (
 select (stamp at time zone 'Europe/Istanbul')::date as today,
 greatest(r.started,(stamp at time zone 'Europe/Istanbul')::date-61) as first
 from private.sibling_room r where r.owner=who
), raw as (
 select false as kid,i.started_at as a,coalesce(i.ended_at,case when s.mode='countdown'
   then i.started_at+make_interval(secs=>greatest(0,s.target_seconds-s.accumulated_seconds))
   else stamp+interval '1 second' end) as b, i.ended_at is null as active
 from public.study_intervals i join public.study_sessions s on s.id=i.session_id and s.user_id=i.user_id
 where i.user_id=who and i.started_at<=stamp and (i.ended_at is null or i.ended_at>=stamp-interval '63 days')
 union all
 select true,t0,t1,false from private.sibling_span where owner=who and t1>=stamp-interval '63 days'
), merged as (
 select kid,unnest(range_agg(tstzrange(a,least(b,stamp),'[)'))) as span
 from raw where least(stamp,b)>a group by kid
), days as (
 select d::date as day,d at time zone 'Europe/Istanbul' as a,(d+interval '1 day') at time zone 'Europe/Istanbul' as b
 from bounds x cross join lateral generate_series(x.first::timestamp,x.today::timestamp,interval '1 day') d
), times as (
 select day,m.kid,floor(sum(extract(epoch from least(upper(span),b)-greatest(lower(span),a))))::int as seconds
 from days join merged m on lower(span)<b and upper(span)>a group by day,m.kid
), results as (
 select d.day,g.me as "myGoal",g.kid as "kidGoal",g.bonus,
 coalesce(t.seconds,0) as me,coalesce(k.seconds,0) as kid
 from days d cross join lateral (select * from private.sibling_goal g where g.owner=who and g.day<=d.day order by day desc limit 1) g
 left join times t on t.day=d.day and not t.kid left join times k on k.day=d.day and k.kid
)
select jsonb_build_object('days',coalesce((select jsonb_agg(to_jsonb(r) order by day) from results r),'[]'::jsonb),
 'myLive',exists(select 1 from raw where active and b>stamp),
 'kidLive',exists(select 1 from private.sibling_device where owner=who and live and seen>stamp-interval '42 seconds'))
$$;
revoke all on function private.sibling_score(uuid,timestamptz) from public,anon,authenticated,service_role;

create function private.sibling_exchange(p_owner uuid,p_token text,p_code text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 op text:=p_data->>'op'; member text:=p_data->>'slot'; actor uuid:=p_owner;
 deny constant jsonb:='{"ok":false}'; stamp timestamptz:=now();
 today date:=(stamp at time zone 'Europe/Istanbul')::date;
 room private.sibling_room%rowtype; cfg jsonb; item jsonb; output jsonb;
 a timestamptz; b timestamptz;
begin
 if p_owner is null then
   if p_token is null or p_token !~ '^[0-9a-f]{64}$' or op not in ('pair','sync','leave','update','reply') then return deny;end if;
   select d.owner,d.slot into actor,member from private.sibling_device d
   where case when op='pair' then d.slot=member and d.invite=p_code and d.expiry>clock_timestamp() else d.token=p_token end for update;
 elsif p_token is not null or op not in ('open','issue','revoke','settings','task','remove','note','update') then return deny;
 end if;
 if actor is null or not exists(select 1 from public.owner_allowlist o join public.classroom_accounts c on c.id=o.user_id
   where o.user_id=actor and c.role='student' and c.status='approved') then return deny;end if;
 if op='update' then
   if member not in ('android','windows') or member is null then return deny;end if;
   return jsonb_build_object('ok',true,'slot',member);
 end if;
 if p_owner is not null and op='issue' then
   insert into private.sibling_room(owner,started) values(actor,today) on conflict do nothing;
   if found then insert into private.sibling_goal values(actor,today,360,40,10);end if;
 end if;
 select * into room from private.sibling_room where owner=actor;
 if not found then
   if p_owner is not null and op='open' then return '{"ok":true,"room":false}'::jsonb;end if;
   if p_owner is null or op<>'settings' then return deny;end if;
   insert into private.sibling_room(owner,started) values(actor,today) returning * into room;
 end if;
 if op='issue' then
   if member is null or member not in ('android','windows') or p_code is null then return deny;end if;
   insert into private.sibling_device(owner,slot,invite,expiry) values(actor,member,p_code,stamp+interval '10 minutes')
   on conflict(owner,slot) do update set invite=excluded.invite,expiry=excluded.expiry where private.sibling_device.token is null;
   if not found then return deny;end if;
 elsif op in ('revoke','leave') then
   delete from private.sibling_device where owner=actor and slot=member;
   if op='leave' then return '{"ok":true}'::jsonb;end if;
 elsif op='pair' then
   update private.sibling_device set invite=null,expiry=null,token=p_token,seen=stamp,build=(p_data->>'build')::int where owner=actor and slot=member;
 elsif op='settings' then
   cfg:=p_data->'settings';
   insert into private.sibling_goal(owner,day,me,kid,bonus)
     values(actor,today,(cfg->>'me')::int,(cfg->>'kid')::int,(cfg->>'bonus')::int)
     on conflict(owner,day) do update set me=excluded.me,kid=excluded.kid,bonus=excluded.bonus;
   update private.sibling_room set settings=cfg where owner=actor returning * into room;
 elsif op='task' then
   if (p_data->>'day')::date not between today and today+90 then return deny;end if;
   insert into private.sibling_task(owner,id,day,title) values(actor,(p_data->>'id')::uuid,(p_data->>'day')::date,p_data->>'title')
   on conflict(owner,id) do update set title=excluded.title,day=excluded.day where not private.sibling_task.done;
   if not found then return deny;end if;
 elsif op='remove' then
   delete from private.sibling_task where owner=actor and id=(p_data->>'id')::uuid and not done;
   if not found then return deny;end if;
 elsif op='note' then
   update private.sibling_room set note=p_data->>'note',note_at=stamp where owner=actor returning * into room;
 elsif op='reply' then
   update private.sibling_room set reply=p_data->>'reply',reply_at=stamp where owner=actor returning * into room;
 elsif op='sync' then
   update private.sibling_device set seen=stamp,live=(p_data->>'live')::boolean,build=(p_data->>'build')::int where owner=actor and slot=member;
   if (room.settings->>'enabled')::boolean then
     for item in select value from jsonb_array_elements(p_data->'spans') loop
       a:=to_timestamp((item->>0)::bigint);b:=to_timestamp((item->>1)::bigint);
       if a < (greatest(room.started,today-61)::timestamp at time zone 'Europe/Istanbul') or a>=b or b>stamp+interval '2 minutes' or b>a+interval '3 hours' then continue;end if;
       insert into private.sibling_span(owner,t0,t1) values(actor,a,b)
       on conflict(owner,t0) do update set t1=excluded.t1 where private.sibling_span.t1<excluded.t1;
     end loop;
   end if;
   for item in select value from jsonb_array_elements(p_data->'marks') loop
     update private.sibling_task set done=(item->>'done')::boolean where owner=actor and id=(item->>'id')::uuid and day<=today;
   end loop;
 end if;
 output:=jsonb_build_object('ok',true,'room',true,'today',today,'asOf',stamp,'settings',room.settings,'started',room.started,
  'note',room.note,'noteAt',room.note_at,'reply',room.reply,'replyAt',room.reply_at,
  'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'day',day,'done',done) order by day,created)
    from private.sibling_task where owner=actor and day>=today-30),'[]'::jsonb));
 if (room.settings->>'enabled')::boolean or p_owner is not null then output:=output||private.sibling_score(actor,stamp);
 else output:=output||'{"days":[],"myLive":false,"kidLive":false}'::jsonb;end if;
 if p_owner is null then return output;end if;
 return output||jsonb_build_object('devices',coalesce((select jsonb_object_agg(slot,jsonb_build_object('connected',token is not null,'expires',expiry,'seen',seen,'build',build))
 from private.sibling_device where owner=actor and (token is not null or expiry>stamp)),'{}'::jsonb));
end $$;
revoke all on function private.sibling_exchange(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function private.sibling_exchange(uuid,text,text,jsonb) to service_role;
create function public.yks_sibling_exchange(p_owner uuid,p_token text,p_code text,p_data jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.sibling_exchange(p_owner,p_token,p_code,p_data)
$$;
revoke all on function public.yks_sibling_exchange(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.yks_sibling_exchange(uuid,text,text,jsonb) to service_role;
