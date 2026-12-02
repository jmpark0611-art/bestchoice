-- Authorize Genie AI requests before handing user content to the provider.
-- New guests may not have a membership row yet. Never re-enable or recreate a
-- membership here. Any accepted deletion request denies new AI work.
begin;
create function public.vs_claim_for_ai(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null
     or exists (select 1 from genie_ops.members m where m.user_id = p_user and m.active is not true)
     or exists (select 1 from genie_ops.requests r where r.user_id = p_user) then
    raise exception 'GENIE_DELETION_REQUESTED' using errcode = '42501';
  end if;
  perform public.vs_claim(p_user);
end
$$;
revoke all on function public.vs_claim_for_ai(uuid) from public, anon, authenticated;
grant execute on function public.vs_claim_for_ai(uuid) to service_role;
commit;
