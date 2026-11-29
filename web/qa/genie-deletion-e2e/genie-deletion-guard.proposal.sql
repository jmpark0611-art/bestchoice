-- LOCAL PROPOSAL ONLY (disposable E2E stack). Not a production migration.
-- Fills two gaps in the intake/worker proposals:
--  1. Genie membership: a user becomes a Genie member on their first Genie write (poll saved for them,
--     vote, report, block). Only members can file a deletion request, so Toss-only accounts in the shared
--     auth.users never match.
--  2. Writes stop once a deletion request exists (received/processing/complete), and an in-flight write
--     either commits before the worker (and is then deleted by it) or waits and is refused.
--     Writers take FOR SHARE on the member row; the worker's UPDATE on that row waits for them.
begin;
do $guard$
begin
  if current_setting('genie.allow_local_guest_delete_proposal', true) is distinct from 'on'
    or to_regclass('genie_ops.members') is null
    or to_regprocedure('genie_ops.complete_deletion(uuid)') is null then
    raise exception 'LOCAL_GUEST_DELETE_FIXTURE_REQUIRED';
  end if;
end
$guard$;

create function genie_ops.guard_genie_write(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $fn$
declare v_active boolean;
begin
  if p_user is null then return; end if;
  insert into genie_ops.members(user_id, active) values (p_user, true) on conflict (user_id) do nothing;
  select m.active into v_active from genie_ops.members m where m.user_id = p_user for share;
  if v_active is distinct from true
     or exists (select 1 from genie_ops.requests r where r.user_id = p_user) then
    raise exception 'GENIE_DELETION_REQUESTED' using errcode = '42501';
  end if;
end
$fn$;
revoke all on function genie_ops.guard_genie_write(uuid) from public, anon, authenticated;

create function genie_ops.tg_guard_vs_polls() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin perform genie_ops.guard_genie_write(new.user_id); return new; end $fn$;
create function genie_ops.tg_guard_vs_votes() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin perform genie_ops.guard_genie_write(new.voter_id); return new; end $fn$;
create function genie_ops.tg_guard_reporter() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin perform genie_ops.guard_genie_write(new.reporter_id); return new; end $fn$;
create function genie_ops.tg_guard_blocker() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin perform genie_ops.guard_genie_write(new.blocker_id); return new; end $fn$;
revoke all on function genie_ops.tg_guard_vs_polls(), genie_ops.tg_guard_vs_votes(),
  genie_ops.tg_guard_reporter(), genie_ops.tg_guard_blocker() from public, anon, authenticated;

create trigger genie_guard_write before insert or update on public.vs_polls
  for each row execute function genie_ops.tg_guard_vs_polls();
create trigger genie_guard_write before insert or update on public.vs_votes
  for each row execute function genie_ops.tg_guard_vs_votes();
create trigger genie_guard_write before insert or update on genie_reporting_private.result_reports
  for each row execute function genie_ops.tg_guard_reporter();
create trigger genie_guard_write before insert or update on genie_question_safety_private.question_reports
  for each row execute function genie_ops.tg_guard_reporter();
create trigger genie_guard_write before insert or update on genie_question_safety_private.author_blocks
  for each row execute function genie_ops.tg_guard_blocker();
commit;
