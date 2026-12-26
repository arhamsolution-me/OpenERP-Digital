-- Record only the module key, never a copy of any customer's payload.
alter table erp_private.audit add column module text;
create index audit_latest on erp_private.audit (at desc, id desc);
create or replace function erp_private.audit_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into erp_private.audit(business_id,action,resource,module)
  values (coalesce(new.business_id,old.business_id),tg_op,coalesce(new.id,old.id)::text,
          coalesce(new.module,old.module));
  return null;
end $$;

-- Billing still grants exactly seven days on creation. Extensions are available
-- only through the audited function below and can never exceed 30 extra days.
alter table public.businesses drop constraint trial_length,
  add constraint trial_length check (trial_ends_at is null or
    (trial_started_at is not null and trial_ends_at between
       trial_started_at + interval '168 hours' and trial_started_at + interval '888 hours'));

create or replace function public.admin_mail_approvals() returns setof uuid
language sql stable security definer set search_path='' as $$
  select business_id from erp_private.mail_approvals
  where public.is_platform_admin() and auth.jwt()->>'aal'='aal2'
$$;

create function public.admin_insights() returns jsonb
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
      where a.at >= now()-interval '720 hours' and a.action in ('INSERT','UPDATE','DELETE')
      group by 1,2,3
    ) x),'[]'),
    'records',coalesce((select jsonb_agg(x) from (
      select business_id,module,count(*) as count from public.records group by 1,2
    ) x),'[]'),
    'audit',coalesce((select jsonb_agg(to_jsonb(x)-'id' order by x.at desc,x.id desc) from (
      select id,at,actor,business_id,action,
        case when action in ('INSERT','UPDATE','DELETE','price.change','user.restore','user.suspend',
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
      select business_id,role,expires_at from erp_private.invites where expires_at>now()
    ) x),'[]')
  );
end $$;

create function public.admin_extend_trial(workspace uuid, days integer, reason text)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
  tenant public.businesses;
  new_end timestamptz;
begin
  if not public.is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Platform administrator access and authenticator verification required';
  end if;
  if days is null or days not between 1 and 30 or reason is null
     or reason !~ '[^[:space:]]' or length(reason)>250 then
    raise exception 'Enter 1–30 days and a reason of up to 250 characters';
  end if;
  select * into tenant from public.businesses where id=workspace and status='active'
    and trial_ends_at is not null and trial_started_at is not null for update;
  if not found or exists(select 1 from erp_private.quotes where business_id=workspace and subscription is not null) then
    raise exception 'Only unpaid trials can be extended';
  end if;
  new_end:=greatest(tenant.trial_ends_at, now())+days*interval '24 hours';
  if new_end>tenant.trial_started_at+interval '888 hours' then
    raise exception 'A trial cannot run beyond 37 days from its original start';
  end if;
  update public.businesses set trial_ends_at=new_end where id=workspace;
  insert into erp_private.audit(actor,business_id,action,resource)
  values(auth.uid(),workspace,'trial.extend',concat(days,' days until ',new_end,' · ',btrim(reason)));
  return new_end;
end $$;

revoke all on function public.admin_insights(),public.admin_extend_trial(uuid,integer,text),
  public.admin_mail_approvals() from public,anon;
grant execute on function public.admin_insights(),public.admin_extend_trial(uuid,integer,text),
  public.admin_mail_approvals() to authenticated;
notify pgrst,'reload schema';
