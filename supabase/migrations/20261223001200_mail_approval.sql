create table erp_private.mail_approvals (
  business_id uuid primary key references public.businesses on delete cascade,
  approved_at timestamptz not null default now()
);
revoke all on erp_private.mail_approvals from public,anon,authenticated;
create function public.can_send_external(workspace uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from erp_private.mail_approvals a join public.businesses b on a.business_id=b.id
 where b.id=workspace and b.owner_id=auth.uid() and b.status='active' and 'email'=any(b.modules))
$$;
revoke all on function public.can_send_external(uuid) from public,anon;
grant execute on function public.can_send_external(uuid) to authenticated;
notify pgrst,'reload schema';
