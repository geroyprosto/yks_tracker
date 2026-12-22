-- Opt in one paired desktop to the same score as the owner's Today page.
-- This capability has no access to management, messages, tasks or pairing.
alter table private.time_devices
  add column race_read_hash text unique,
  add constraint desktop_race_only check (
    race_read_hash is null or (
      kind = 'desktop' and race_read_hash ~ '^[a-f0-9]{64}$'
      and race_read_hash <> token_hash and race_read_hash is distinct from calendar_read_hash
    )
  );

create function private.desktop_race(p_hash text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid;
  display_name text;
  stamp timestamptz := now();
begin
  select d.user_id into actor
    from private.time_devices d
    join public.owner_allowlist o on o.user_id = d.user_id
    join public.classroom_accounts a on a.id = d.user_id
   where d.kind = 'desktop' and d.race_read_hash = p_hash
     and a.role = 'student' and a.status = 'approved';
  if not found then return null; end if;
  select r.settings->>'name' into display_name
    from private.sibling_room r where r.owner = actor and r.settings->>'enabled' = 'true';
  if not found then return '{"enabled":false}'::jsonb; end if;
  return jsonb_build_object('enabled',true,'name',display_name,'asOf',stamp)
    || private.sibling_score(actor, stamp);
end;
$$;
revoke all on function private.desktop_race(text) from public, anon, authenticated;
grant execute on function private.desktop_race(text) to service_role;

create function public.yks_desktop_race(p_hash text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.desktop_race(p_hash);
$$;
revoke all on function public.yks_desktop_race(text) from public, anon, authenticated;
grant execute on function public.yks_desktop_race(text) to service_role;
