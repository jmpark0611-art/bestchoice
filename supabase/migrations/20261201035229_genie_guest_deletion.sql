-- Genie (결정해지니) guest deletion: request -> server processing -> receipt.
-- Scope: Genie data only (vs_*, Genie reports/blocks). Never deletes auth.users or Toss (bc_*) data.
-- Contents: genie_ops schema (members, requests), request_deletion / get_deletion_receipt (owner only),
-- complete_deletion worker, write guard triggers (membership on first Genie write; no writes once a request
-- exists), processor for pg_cron, public wrapper RPCs for the app, backfill of existing Genie users.
-- Verified in a disposable local Supabase (Auth + PostgREST + Postgres) before applying. Rollback: rollback.sql.
do $pre$
begin
  if to_regclass('public.vs_polls') is null or to_regclass('public.vs_votes') is null
    or to_regclass('genie_reporting_private.result_reports') is null
    or to_regclass('genie_question_safety_private.question_reports') is null
    or to_regclass('genie_question_safety_private.author_blocks') is null then
    raise exception 'GENIE_BASE_SCHEMA_REQUIRED';
  end if;
end
$pre$;

create schema genie_ops;
revoke all on schema genie_ops from public;
grant usage on schema genie_ops to authenticated;
create table genie_ops.members (
  user_id uuid primary key references auth.users(id),
  active boolean not null
);
create table genie_ops.requests (
  request_id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  status text not null default 'received' check (status in ('received', 'processing', 'complete')),
  received_at timestamptz not null default current_timestamp,
  unique (user_id)
);
alter table genie_ops.members enable row level security;
alter table genie_ops.requests enable row level security;
create policy member_self on genie_ops.members for select to authenticated
  using ((select auth.uid()) = user_id and active);
create policy request_self on genie_ops.requests for select to authenticated
  using ((select auth.uid()) = user_id);
create policy request_create on genie_ops.requests for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'received'
    and exists (select 1 from genie_ops.members m where m.user_id = requests.user_id and m.active));
revoke all on all tables in schema genie_ops from public, anon, authenticated;
grant select (user_id, active) on genie_ops.members to authenticated;
grant select (user_id, request_id, status, received_at), insert (user_id)
  on genie_ops.requests to authenticated;

create function genie_ops.request_deletion()
returns table (request_id uuid, status text)
language plpgsql security invoker set search_path = ''
as $$
declare caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'Existing session required' using errcode = '42501';
  end if;
  if exists (select 1 from genie_ops.requests r where r.user_id = caller) then
    return query select r.request_id, r.status from genie_ops.requests r where r.user_id = caller;
    return;
  end if;
  insert into genie_ops.requests (user_id) values (caller)
    on conflict (user_id) do nothing;
  return query select r.request_id, r.status from genie_ops.requests r where r.user_id = caller;
end;
$$;
revoke all on function genie_ops.request_deletion() from public, anon, authenticated;
grant execute on function genie_ops.request_deletion() to authenticated;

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

create function genie_ops.get_deletion_receipt(p_receipt uuid)
returns table (request_id uuid, status text)
language sql stable security invoker set search_path=''
as $receipt$
  select r.request_id, r.status from genie_ops.requests r
    where r.request_id=p_receipt and r.user_id=(select auth.uid())
$receipt$;
revoke all on function genie_ops.get_deletion_receipt(uuid) from public, anon, authenticated;
grant execute on function genie_ops.get_deletion_receipt(uuid) to authenticated;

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

-- Existing Genie users become members so they can request deletion without writing again.
insert into genie_ops.members(user_id, active)
select u, true from (
  select user_id u from public.vs_polls
  union select voter_id from public.vs_votes
  union select reporter_id from genie_reporting_private.result_reports
  union select reporter_id from genie_question_safety_private.question_reports
  union select blocker_id from genie_question_safety_private.author_blocks
) x where u is not null
on conflict (user_id) do nothing;

-- App entry points in the exposed public schema (genie_ops itself stays unexposed).
create function public.genie_request_deletion()
returns table (request_id uuid, status text)
language sql security invoker set search_path = ''
as $$ select * from genie_ops.request_deletion() $$;
create function public.genie_get_deletion_receipt(p_receipt uuid)
returns table (request_id uuid, status text)
language sql stable security invoker set search_path = ''
as $$ select * from genie_ops.get_deletion_receipt(p_receipt) $$;
revoke all on function public.genie_request_deletion(), public.genie_get_deletion_receipt(uuid) from public, anon, authenticated;
grant execute on function public.genie_request_deletion(), public.genie_get_deletion_receipt(uuid) to authenticated;

-- Server processing every 5 minutes (03:10 KST purge jobs are unchanged).
select cron.schedule('genie-process-deletion-requests', '*/5 * * * *', 'select genie_ops.process_deletion_requests()');
