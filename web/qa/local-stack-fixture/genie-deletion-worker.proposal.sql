-- Local disposable integration proposal, not a deployed migration.
-- Requires the isolated consent candidate's base schema, both reporting fixtures,
-- and the separate local intake proof. Never use on a linked/live project.
begin;
do $guard$
begin
  if current_setting('genie.allow_local_guest_delete_proposal',true) is distinct from 'on'
    or to_regclass('genie_ops.requests') is null
    or to_regclass('genie_question_safety_private.question_reports') is null
    or to_regclass('genie_reporting_private.result_reports') is null then
    raise exception 'LOCAL_GUEST_DELETE_FIXTURE_REQUIRED';
  end if;
end
$guard$;

create function genie_ops.complete_deletion(p_receipt uuid)
returns boolean
language plpgsql security invoker set search_path=''
as $worker$
declare
  req genie_ops.requests%rowtype;
begin
  select * into req from genie_ops.requests where request_id=p_receipt for update;
  if not found then return false; end if;
  if req.status='complete' then return true; end if;
  update genie_ops.members set active=false where user_id=req.user_id and active;
  if not found then raise exception 'GENIE_SCOPE_UNVERIFIED'; end if;

  delete from genie_reporting_private.result_reports where reporter_id=req.user_id;
  delete from genie_reporting_private.user_daily_limits where reporter_id=req.user_id;
  delete from genie_question_safety_private.question_reports where reporter_id=req.user_id;
  delete from genie_question_safety_private.user_daily_limits where reporter_id=req.user_id;
  delete from genie_question_safety_private.author_blocks
    where blocker_id=req.user_id or author_id=req.user_id;
  delete from public.vs_votes where voter_id=req.user_id;
  delete from public.vs_user_limits where user_id=req.user_id;
  -- In the current schema, votes and reports tied to owned polls also cascade.
  delete from public.vs_polls where user_id=req.user_id;
  update genie_ops.requests set status='complete' where request_id=p_receipt;
  return true;
end
$worker$;
revoke all on function genie_ops.complete_deletion(uuid) from public, anon, authenticated;

-- Deliberately read-only: never creates a request, guest or status.
-- Keep receipt retrieval possible for an authenticated original owner after
-- Genie operations are revoked, without exposing held or deleted decisions.
create function genie_ops.get_deletion_receipt(p_receipt uuid)
returns table (request_id uuid, status text)
language sql stable security invoker set search_path=''
as $receipt$
  select r.request_id, r.status from genie_ops.requests r
    where r.request_id=p_receipt and r.user_id=(select auth.uid())
$receipt$;
revoke all on function genie_ops.get_deletion_receipt(uuid) from public, anon, authenticated;
grant execute on function genie_ops.get_deletion_receipt(uuid) to authenticated;
commit;