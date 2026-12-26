create table erp_private.user_access (
 user_id uuid primary key references auth.users on delete cascade,
 suspended boolean not null default false, revoked_at timestamptz
);
revoke all on erp_private.user_access from public,anon,authenticated;
-- Apply to this project's REST entry point. Checks both session revocation and MFA.
create or replace function erp_private.assert_session() returns void language plpgsql stable security definer set search_path='' as $$
declare claims jsonb := auth.jwt();
begin
 if claims->>'role' is distinct from 'authenticated' then return; end if;
 if exists(select from erp_private.user_access where user_id=auth.uid() and suspended)
 then raise sqlstate 'PT403' using message='Account access suspended. Contact your administrator.'; end if;
 if not exists(select 1 from auth.sessions where created_at>coalesce((select revoked_at from erp_private.user_access where user_id=auth.uid()),'-infinity'::timestamptz) and user_id=auth.uid() and id=(claims->>'session_id')::uuid and (not_after is null or not_after>now()))
 then raise sqlstate 'PT401' using message='Session expired. Sign in again.'; end if;
 if claims->>'aal' is distinct from 'aal2' and exists(select from auth.mfa_factors where user_id=auth.uid() and status='verified')
 then raise sqlstate 'PT403' using message='Verify your second factor to continue.'; end if;
end $$;
create or replace function public.admin_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Platform administrator access and authenticator verification required'; end if;
  return jsonb_build_object(
    'businesses',coalesce((select jsonb_agg(b order by created_at desc) from public.businesses b),'[]'),
    'users',coalesce((select jsonb_agg(u) from (select u.id,u.email,u.created_at,u.last_sign_in_at,p.full_name,coalesce(a.suspended,false) suspended,exists(select from erp_private.admins where user_id=u.id) is_admin,exists(select from auth.mfa_factors where user_id=u.id and status='verified') mfa from auth.users u left join public.profiles p on p.user_id=u.id left join erp_private.user_access a on a.user_id=u.id) u),'[]'),
    'members',coalesce((select jsonb_agg(m) from (
      select id as business_id,owner_id as user_id,'owner' as role from public.businesses
      union all select business_id,user_id,role from erp_private.members
    ) m),'[]')
  );
end $$;

create or replace function public.admin_set_price(module_id text,new_price integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Platform administrator access and authenticator verification required'; end if;
  update public.modules set price = new_price where id = module_id;
  if not found then raise exception 'Unknown module'; end if;
  insert into erp_private.audit(action,resource) values ('price.change',module_id || '=' || new_price::text);
end $$;


create function public.admin_user_access(target uuid, operation text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Verified administrator required'; end if;
 if target=auth.uid() or exists(select from erp_private.admins where user_id=target) then raise exception 'Administrator accounts are protected';end if;
 if operation is null or operation not in ('suspend','restore','revoke') then raise exception 'Invalid operation';end if;
 insert into erp_private.user_access as a(user_id,suspended,revoked_at) values(target,operation='suspend',clock_timestamp())
 on conflict(user_id) do update set suspended=case when operation='revoke' then a.suspended else excluded.suspended end,revoked_at=excluded.revoked_at;
 insert into erp_private.audit(actor,action,resource) values(auth.uid(),'user.'||operation,target::text);
end $$;
revoke all on function public.admin_user_access(uuid,text) from public,anon;
grant execute on function public.admin_user_access(uuid,text) to authenticated;
notify pgrst,'reload schema';
