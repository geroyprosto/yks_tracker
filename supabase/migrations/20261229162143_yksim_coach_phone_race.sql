-- Older Android shells already support authenticated pulls. Route only the
-- explicit scoreboard view here, leaving replication and calendar grants intact.
create function private.coach_phone_race(credential text, pairing text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  denied constant jsonb := '{"ok":false,"code":"denied"}';
  score jsonb;
  days jsonb;
begin
  if auth.uid() is not null or credential is null or credential !~ '^[0-9a-f]{64}$' then
    return denied;
  end if;
  -- No owner, device hash, or desktop capability is accepted from the caller.
  -- desktop_race confirms the account, allowlist and active room.
  select private.desktop_race(d.race_read_hash) into score
    from private.coach_clients c
    join private.coach_devices p on p.user_id=c.user_id
    join private.time_devices d on d.user_id=c.user_id and d.kind='desktop'
   where c.device_digest=encode(sha256(convert_to(credential,'utf8')),'hex')
     and p.epoch::text=pairing and d.race_read_hash is not null;
  if score is null then return denied; end if;
  if score->>'enabled' is distinct from 'true' then
    return '{"ok":true,"board":{"enabled":false}}'::jsonb;
  end if;
  -- Do not share bonus, family messages, settings or the encrypted study packet.
  select jsonb_agg(jsonb_build_object('day',r->'day','me',r->'me','kid',r->'kid',
    'myGoal',r->'myGoal','kidGoal',r->'kidGoal') order by r->>'day') into days
    from jsonb_array_elements(score->'days') r;
  if days is null or jsonb_array_length(days)>62 then return '{"ok":false,"code":"unavailable"}'::jsonb; end if;
  return jsonb_build_object('ok',true,'board',jsonb_build_object('enabled',true,
    'name',score->'name','asOf',score->'asOf','myLive',score->'myLive','kidLive',score->'kidLive','days',days));
end;
$$;
revoke all on function private.coach_phone_race(text,text) from public,anon,authenticated,service_role;
grant execute on function private.coach_phone_race(text,text) to anon;

create or replace function public.yks_koc_sync(credential text,msg jsonb)
returns jsonb language sql security invoker set search_path=''
return case when msg->>'op'='pull' and msg->>'view'='race'
  then private.coach_phone_race(credential,msg->>'epoch')
  else private.coach_relay(credential,msg) end;
