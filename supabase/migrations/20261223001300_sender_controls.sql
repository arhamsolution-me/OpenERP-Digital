create function public.admin_mail_approvals() returns setof uuid
language sql stable security definer set search_path='' as $$
  select business_id from erp_private.mail_approvals where public.is_platform_admin()
$$;

create function public.admin_mail_permission(workspace uuid, approved boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Verify your platform administrator account with an authenticator first';
  end if;
  if approved then
    if not exists(select from public.businesses where id=workspace and status='active' and 'email'=any(modules)) then
      raise exception 'An active Email subscription is required';
    end if;
    insert into erp_private.mail_approvals(business_id) values(workspace) on conflict do nothing;
  else
    delete from erp_private.mail_approvals where business_id=workspace;
  end if;
  insert into erp_private.audit(actor,business_id,action)
  values(auth.uid(),workspace,case when approved then 'mail.approve' else 'mail.revoke' end);
end $$;
revoke all on function public.admin_mail_approvals(), public.admin_mail_permission(uuid,boolean) from public,anon;
grant execute on function public.admin_mail_approvals(), public.admin_mail_permission(uuid,boolean) to authenticated;
notify pgrst,'reload schema';
