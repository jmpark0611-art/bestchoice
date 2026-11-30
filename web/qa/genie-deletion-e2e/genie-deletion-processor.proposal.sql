-- LOCAL PROPOSAL ONLY. Server-side processor for received Genie deletion requests.
-- Intended to run from pg_cron as postgres (e.g. every 5 minutes). Each request is processed in its own
-- subtransaction: a failing request stays 'received' and does not block the others.
begin;
do $guard$
begin
  if current_setting('genie.allow_local_guest_delete_proposal', true) is distinct from 'on'
    or to_regprocedure('genie_ops.complete_deletion(uuid)') is null then
    raise exception 'LOCAL_GUEST_DELETE_FIXTURE_REQUIRED';
  end if;
end
$guard$;

create function genie_ops.process_deletion_requests(p_limit integer default 50)
returns integer
language plpgsql security invoker set search_path = ''
as $fn$
declare r record; v_done integer := 0;
begin
  for r in select q.request_id from genie_ops.requests q where q.status = 'received'
           order by q.received_at limit greatest(1, least(p_limit, 500)) loop
    begin
      if genie_ops.complete_deletion(r.request_id) then v_done := v_done + 1; end if;
    exception when others then
      raise warning 'genie deletion request % not processed: %', r.request_id, sqlstate;
    end;
  end loop;
  return v_done;
end
$fn$;
revoke all on function genie_ops.process_deletion_requests(integer) from public, anon, authenticated;
commit;
