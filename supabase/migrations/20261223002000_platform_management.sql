alter table erp_private.invites add column invitation_id uuid not null default gen_random_uuid() unique;
-- Keep administrative restrictions independent of subscription events.
alter table public.businesses add column access_state text not null default 'open' check(access_state in ('open','blocked','archived')), add column resume_status text check(resume_status in ('active','inactive'));
create function erp_private.guard_restriction() returns trigger language plpgsql set search_path='' as $$
begin
 if new.access_state='open' then
   if old.access_state<>'open' then new.status:=old.resume_status; new.resume_status:=null; end if;
 else
   if old.access_state='open' then new.resume_status:=old.status;
   elsif new.access_state=old.access_state then new.resume_status:=new.status;
   end if;
   new.status:='inactive';
 end if;
 return new;
end $$;
create trigger restrict_workspace before update of status,access_state on public.businesses for each row execute function erp_private.guard_restriction();
create or replace function public.business_role(workspace uuid) returns text
language sql stable security definer set search_path='' as $$
 select case when b.access_state<>'open' then 'blocked' when b.owner_id=auth.uid() then 'owner' else m.role end
 from public.businesses b left join erp_private.members m on m.business_id=b.id and m.user_id=auth.uid()
 where b.id=workspace and (b.owner_id=auth.uid() or m.user_id is not null)
$$;
create function public.admin_manage(operation text,target uuid,details jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare w uuid; actor_id uuid:=auth.uid(); title text:=nullif(trim(details->>'name'),''); member_id uuid; reason text:=nullif(trim(details->>'reason'),'');
begin
 if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Verified administrator required'; end if;
 if reason is null or length(reason)>250 then raise exception 'Enter a reason of up to 250 characters';end if;
 if operation='profile' then
   if exists(select 1 from erp_private.admins where user_id=target) then raise exception 'Use My profile for administrator accounts';end if;
   update public.profiles set full_name=title,job_title=nullif(trim(details->>'job_title'),''),department=nullif(trim(details->>'department'),''),phone=nullif(trim(details->>'phone'),'') where user_id=target;
   if not found then raise exception 'Profile unavailable';end if;
 else
   w:=target;
   perform 1 from public.businesses where id=w for update;
   if not found then raise exception 'Business unavailable'; end if;
   if operation='business' then
     update public.businesses set name=title,industry=nullif(trim(details->>'industry'),'') where id=w;
     insert into public.business_settings(business_id,city,country,team_size) values(w,trim(details->>'city'),trim(details->>'country'),trim(details->>'team_size'))
     on conflict(business_id) do update set city=excluded.city,country=excluded.country,team_size=excluded.team_size;
   elsif operation in ('block','archive','unblock') then
     update public.businesses set access_state=case operation when 'block' then 'blocked' when 'archive' then 'archived' else 'open' end
     where id=w and ((access_state='open' and operation in ('block','archive')) or (access_state<>'open' and operation='unblock'));
     if not found then raise exception 'Workspace access changed. Refresh first.'; end if;
   elsif operation in ('manager','staff','remove') then
     member_id:=(details->>'member_id')::uuid;
     if exists(select 1 from erp_private.admins where user_id=member_id) or exists(select 1 from public.businesses where id=w and owner_id=member_id) then raise exception 'Protected membership';end if;
     if operation='remove' then
       delete from erp_private.members where business_id=w and user_id=member_id;
       if not found then raise exception 'Member not found';end if;
       delete from erp_private.invites i using auth.users u where i.business_id=w and u.id=member_id and lower(u.email)=lower(i.email);
     else
       update erp_private.members set role=operation where business_id=w and user_id=member_id;
       if not found then raise exception 'Member not found';end if;
     end if;
   elsif operation='cancel_invite' then
     delete from erp_private.invites where business_id=w and invitation_id=(details->>'invitation_id')::uuid;
     if not found then raise exception 'Invitation unavailable';end if;
   else raise exception 'Unsupported action';end if;
 end if;
 insert into erp_private.audit(actor,business_id,action,resource) values(actor_id,w,'admin.'||operation,concat(coalesce(member_id,target),' · ',reason));
end $$;
revoke all on function public.admin_manage(text,uuid,jsonb) from public,anon;
grant execute on function public.admin_manage(text,uuid,jsonb) to authenticated;
create or replace function public.admin_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Platform administrator access and authenticator verification required'; end if;
  return jsonb_build_object(
    'businesses',coalesce((select jsonb_agg(b order by created_at desc) from public.businesses b),'[]'),
    'users',coalesce((select jsonb_agg(u) from (select u.id,u.email,u.created_at,u.last_sign_in_at,p.full_name,p.department,p.job_title,p.phone,u.email_confirmed_at,coalesce(a.suspended,false) suspended,exists(select from erp_private.admins where user_id=u.id) is_admin,exists(select from auth.mfa_factors where user_id=u.id and status='verified') mfa from auth.users u left join public.profiles p on p.user_id=u.id left join erp_private.user_access a on a.user_id=u.id) u),'[]'),
    'members',coalesce((select jsonb_agg(m) from (
      select id as business_id,owner_id as user_id,'owner' as role from public.businesses
      union all select business_id,user_id,role from erp_private.members
    ) m),'[]')
  );
end $$;
create or replace function public.admin_insights() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Platform administrator access and authenticator verification required';
  end if;
  return jsonb_build_object(
    'usage',coalesce((select jsonb_agg(x order by last_at desc) from (
      -- Legacy audit events contain a record UUID only. Deleted legacy records
      -- have no remaining reliable module reference.
      select a.business_id,a.actor as user_id,coalesce(a.module,r.module,'unknown') as module,
             count(*) as actions,max(a.at) as last_at
      from erp_private.audit a
      left join public.records r on a.module is null and r.business_id=a.business_id
        and r.id=case when a.resource ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                      then a.resource::uuid end
      where exists(select 1 from public.businesses existing where existing.id=a.business_id) and a.at >= now()-interval '720 hours' and a.action in ('INSERT','UPDATE','DELETE')
      group by 1,2,3
    ) x),'[]'),
    'records',coalesce((select jsonb_agg(x) from (
      select business_id,module,count(*) as count from public.records group by 1,2
    ) x),'[]'),
    'audit',coalesce((select jsonb_agg(to_jsonb(x)-'id' order by x.at desc,x.id desc) from (
      select id,at,actor,business_id,action,
        case when action like 'admin.%' or action in ('INSERT','UPDATE','DELETE','price.change','user.restore','user.suspend',
             'user.revoke','team.manager','team.staff','team.remove','trial.extend') then resource end as resource
      from erp_private.audit order by at desc,id desc limit 100
    ) x),'[]'),
    'subscriptions',coalesce((select jsonb_agg(x) from (
      select business_id,subscription,last_event from erp_private.quotes
      where subscription is not null and business_id is not null
    ) x),'[]'),
    'locations',coalesce((select jsonb_agg(x) from (
      select business_id,city,country,team_size from public.business_settings
    ) x),'[]'),
    'invites',coalesce((select jsonb_agg(x) from (
      select business_id,invitation_id,left(email,1)||'…@'||split_part(email,'@',2) as recipient,role,expires_at from erp_private.invites where expires_at>now()
    ) x),'[]')
  );
end $$;
notify pgrst,'reload schema';
