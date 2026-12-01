-- LOCAL PROPOSAL ONLY. Do not apply to a hosted project.
begin;
do $guard$
begin
  if current_setting('genie.allow_local_guest_delete_proposal',true) is distinct from 'on'
    or to_regclass('auth.users') is null
    or to_regclass('public.vs_polls') is null then
    raise exception 'LOCAL_GUEST_DELETE_FIXTURE_REQUIRED';
  end if;
end
$guard$;
-- Isolated proof of the request queue only. Not a production migration.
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
commit;
