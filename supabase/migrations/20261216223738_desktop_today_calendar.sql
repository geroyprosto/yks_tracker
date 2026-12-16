-- Explicit opt-in for one paired desktop. The duration credential itself
-- must not be accepted as a calendar credential, even on the same device.
alter table private.time_devices
  add column calendar_read_hash text unique,
  add constraint desktop_calendar_only check (
    calendar_read_hash is null or (
      kind = 'desktop' and calendar_read_hash ~ '^[0-9a-f]{64}$'
      and calendar_read_hash <> token_hash
    )
  );

create function private.desktop_calendar_owner(p_hash text)
returns uuid language sql stable security definer set search_path = '' as $$
  select d.user_id
    from private.time_devices d
    join public.owner_allowlist o on o.user_id = d.user_id
    join public.classroom_accounts a on a.id = d.user_id
   where d.kind = 'desktop' and d.calendar_read_hash = p_hash
     and a.role = 'student' and a.status = 'approved';
$$;
revoke all on function private.desktop_calendar_owner(text) from public, anon, authenticated;
grant execute on function private.desktop_calendar_owner(text) to service_role;

create function public.yks_desktop_calendar_owner(p_hash text)
returns uuid language sql stable security invoker set search_path = '' as $$
  select private.desktop_calendar_owner(p_hash);
$$;
revoke all on function public.yks_desktop_calendar_owner(text) from public, anon, authenticated;
grant execute on function public.yks_desktop_calendar_owner(text) to service_role;
