alter table erp_private.user_access add column archived_at timestamptz, add constraint archived_requires_suspension check(archived_at is null or suspended);
create function public.admin_archive_user(target uuid,archive boolean,reason text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Verified administrator required'; end if;
 if archive is null or reason is null or reason !~ '[^[:space:]]' or length(reason)>250 then raise exception 'Reason required';end if;
 if target=auth.uid() or exists(select 1 from erp_private.admins where user_id=target) then raise exception 'Protected administrator';end if;
 perform 1 from auth.users where id=target for update;
 if not found then raise exception 'Account unavailable';end if;
 if archive then
   if exists(select 1 from public.businesses where owner_id=target and access_state='open') then raise exception 'Block or archive owned businesses first'; end if;
   insert into erp_private.user_access(user_id,suspended,revoked_at,archived_at) values(target,true,clock_timestamp(),now())
   on conflict(user_id) do update set suspended=true,revoked_at=excluded.revoked_at,archived_at=excluded.archived_at;
 else
   update erp_private.user_access set suspended=false,revoked_at=clock_timestamp(),archived_at=null where user_id=target and archived_at is not null;
   if not found then raise exception 'Account is not archived';end if;
 end if;
 insert into erp_private.audit(actor,action,resource) values(auth.uid(),case when archive then 'admin.archive_user' else 'admin.restore_user' end,concat(target,' · ',trim(reason)));
end $$;
revoke all on function public.admin_archive_user(uuid,boolean,text) from public,anon;
grant execute on function public.admin_archive_user(uuid,boolean,text) to authenticated;
create or replace function public.admin_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Platform administrator access and authenticator verification required'; end if;
  return jsonb_build_object(
    'businesses',coalesce((select jsonb_agg(b order by created_at desc) from public.businesses b),'[]'),
    'users',coalesce((select jsonb_agg(u) from (select u.id,u.email,u.created_at,u.last_sign_in_at,p.full_name,p.department,p.job_title,p.phone,u.email_confirmed_at,a.archived_at,coalesce(a.suspended,false) suspended,exists(select from erp_private.admins where user_id=u.id) is_admin,exists(select from auth.mfa_factors where user_id=u.id and status='verified') mfa from auth.users u left join public.profiles p on p.user_id=u.id left join erp_private.user_access a on a.user_id=u.id) u),'[]'),
    'members',coalesce((select jsonb_agg(m) from (
      select id as business_id,owner_id as user_id,'owner' as role from public.businesses
      union all select business_id,user_id,role from erp_private.members
    ) m),'[]')
  );
end $$;
notify pgrst,'reload schema';