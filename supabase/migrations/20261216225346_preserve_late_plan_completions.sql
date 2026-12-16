-- An offline checkmark may reach us after the midnight expiry job. Restore only
-- the matched system-expired row as completed, never a user's deleted task.
alter function private.save_plan_change(uuid,text,jsonb) rename to save_current_plan_change;
create function private.save_plan_change(actor uuid,device text,change jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  tid uuid:=(change->>'id')::uuid;
  old_task public.tasks;
  updated_task public.tasks;
  receipt jsonb;
begin
  if (change->>'base')::int>0 and (change->'task'->>'progress')::numeric=1
      and not exists(select 1 from public.tasks where user_id=actor and id=tid)
      and not exists(select 1 from private.plan_receipts where user_id=actor and request_id=(change->>'request')::uuid) then
    select t.* into old_task from (
      select action,old_value from public.audit_log where user_id=actor and entity='task' and entity_id=tid
        and action in ('task.delete','task.expire') order by occurred_at desc limit 1
    ) a cross join lateral jsonb_populate_record(null::public.tasks,a.old_value) t
    where a.action='task.expire' and t.user_id=actor and t.id=tid and t.revision=(change->>'base')::int;
    if found then
      updated_task:=old_task;
      updated_task.progress:=1;
      updated_task.revision:=old_task.revision+1;
      updated_task.updated_at:=clock_timestamp();
      select coalesce(jsonb_agg(s||'{"completed":true}'::jsonb order by n),'[]') into updated_task.steps
        from jsonb_array_elements(old_task.steps) with ordinality e(s,n);
      insert into public.tasks select (updated_task).*;
      insert into public.audit_log(user_id,entity,entity_id,action,old_value,new_value,source)
        values(actor,'task',tid,'task.complete_offline',to_jsonb(old_task),to_jsonb(updated_task),device);
      receipt:=jsonb_build_object('id',tid,'revision',updated_task.revision);
      insert into private.plan_receipts(user_id,request_id,fingerprint,receipt)
        values(actor,(change->>'request')::uuid,md5(change::text),receipt);
      return receipt;
    end if;
  end if;
  return private.save_current_plan_change(actor,device,change);
end $$;
revoke all on function private.save_plan_change(uuid,text,jsonb) from public,anon,authenticated,service_role;
