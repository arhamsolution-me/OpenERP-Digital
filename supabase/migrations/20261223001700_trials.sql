-- Trial eligibility is per owner. Retain the start timestamp after conversion.
alter table public.businesses
  add column trial_started_at timestamptz,
  add column trial_ends_at timestamptz,
  add constraint trial_length check (trial_ends_at is null or
    (trial_started_at is not null and trial_ends_at = trial_started_at + interval '168 hours'));
create unique index businesses_one_trial on public.businesses(owner_id) where trial_started_at is not null;
alter table erp_private.quotes
  add column settings jsonb not null default '{}',
  add column stripe_session text unique;

-- Do not rely on a scheduler or browser clock. Every record and mailbox policy
-- checks the expiry while owners still have access to billing and settings.
create or replace function erp_private.can_access(workspace uuid, feature text, deleting boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.businesses b where b.id = workspace and b.status = 'active'
      and (b.trial_ends_at is null or b.trial_ends_at > now())
      and feature = any(b.modules) and case public.business_role(workspace)
        when 'owner' then true
        when 'manager' then true
        when 'staff' then not deleting and feature not in ('employees','attendance','expenses','payroll','ai','automation')
        else false
      end
  )
$$;
create or replace function public.can_send_external(workspace uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.business_role(workspace)='owner' and erp_private.can_access(workspace,'email')
   and exists(select from erp_private.mail_approvals where business_id=workspace)
$$;

create or replace function erp_private.require_business_plan() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.businesses where id=new.business_id and plan='business'
    and status='active' and (trial_ends_at is null or trial_ends_at>now())) then
    raise exception 'Team access requires an active Business plan';
 end if;
 return new;
end $$;

-- Expired invitations must not prevent login into an unrelated active workspace.
create or replace function public.claim_invitations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  address text;
  claimed integer;
begin
  select lower(email) into address from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if address is null then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended(address,0));
  with accepted as (
    delete from erp_private.invites i where i.email=address and i.expires_at>now()
      and exists(select from public.businesses b where b.id=i.business_id and b.status='active'
        and (b.trial_ends_at is null or b.trial_ends_at>now()))
    returning *
  ), joined as (
    insert into erp_private.members(business_id,user_id,role)
      select business_id,auth.uid(),role from accepted
      on conflict do nothing returning business_id
  )
  insert into erp_private.audit(business_id,action) select business_id,'team.join' from joined;
  get diagnostics claimed = row_count;
  return claimed;
end $$;

create or replace function public.reserve_assistant_request(buyer uuid,workspace uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select from public.businesses b left join erp_private.members m
      on b.id = m.business_id and m.user_id = buyer
    where b.id = workspace and b.status = 'active' and 'ai' = any(b.modules)
      and (b.trial_ends_at is null or b.trial_ends_at>now())
      and (b.owner_id = buyer or m.role = 'manager')
  ) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(workspace::text,2));
  if (select count(*) from erp_private.audit where business_id = workspace
      and action = 'ai.request' and at > now() - interval '24 hours') >= 100 then return false; end if;
  insert into erp_private.audit(actor,business_id,action) values (buyer,workspace,'ai.request');
  return true;
end $$;

create function erp_private.initial_settings(workspace uuid, details jsonb)
returns void language sql set search_path='' as $$
 insert into public.business_settings(business_id,phone,email,address,timezone,website,receipt_footer)
 values(workspace,details->>'phone',details->>'email',details->>'address',details->>'timezone',
         details->>'website',details->>'receipt_footer')
 on conflict do nothing
$$;
revoke all on function erp_private.initial_settings(uuid,jsonb) from public,anon,authenticated;

drop function public.begin_checkout(uuid,text,text,text[],integer,text,text,integer);
create function public.begin_checkout(
  buyer uuid, workspace_name text, sector text, selection text[], expected integer,
  chosen_plan text default 'business', cycle text default 'month', periods integer default 1,
  starting_trial boolean default false, conversion uuid default null, details jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  requested text[];
  amount integer; due bigint;
  valid boolean;
  quote erp_private.quotes;
  tenant public.businesses;
begin
  if workspace_name is null or sector is null or length(trim(workspace_name)) not between 1 and 100
    or length(trim(sector)) not between 1 and 80 or coalesce(cardinality(selection),0) not between 1 and 100
    or jsonb_typeof(details) is distinct from 'object' or length(details::text)>8192
    or length(details->>'phone')>40 or length(details->>'email')>254 or length(details->>'address')>500
    or length(details->>'timezone')>80 or length(details->>'website')>500 or length(details->>'receipt_footer')>500
    or length(details->>'country')>100 or length(details->>'city')>100 or length(details->>'postal_code')>24
    or length(details->>'legal_name')>200 or length(details->>'billing_email')>254 or length(details->>'team_size')>40 then
    raise exception 'Invalid business details';
  end if;
  if nullif(details->>'website','') !~ '^https?://[^[:space:]]+$' then
    raise exception 'Include http:// or https:// in the website address';
  end if;
  if nullif(details->>'email','') !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+$'
    or nullif(details->>'billing_email','') !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+$' then
    raise exception 'Check the business email addresses';
  end if;
  if chosen_plan is null or chosen_plan not in ('personal','business') or cycle is null or cycle not in ('month','year')
      or periods is null or periods not between 1 and (case cycle when 'month' then 36 else 3 end) then
    raise exception 'Invalid plan or cycle';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(buyer::text,1));

  if conversion is not null then
    -- Lock this purchase to its original quote. Client input cannot reassign a
    -- subscription, drop modules, change intervals or substitute a lower price.
    select * into tenant from public.businesses where id=conversion and owner_id=buyer
      and trial_ends_at is not null and status='active' for update;
    if not found or starting_trial or tenant.plan<>chosen_plan or tenant.billing_unit<>cycle
       or tenant.billing_count<>periods or tenant.cycle_total is distinct from expected
       or tenant.modules is distinct from array(select unnest(selection) order by 1) then
      raise exception 'Check the original trial plan and sign in as its owner';
    end if;
    select * into quote from erp_private.quotes where business_id=tenant.id;
    if not found then
      insert into erp_private.quotes(owner_id,business_id,business_name,industry,modules,monthly,plan,billing_unit,billing_count,cycle_total)
      values (buyer,tenant.id,tenant.name,tenant.industry,tenant.modules,tenant.monthly,tenant.plan,tenant.billing_unit,
        tenant.billing_count,tenant.cycle_total) returning * into quote;
    end if;
  else
    select array_agg(id order by id),sum(price),bool_and(requires <@ selection),
      sum(round(price::numeric * periods * case when chosen_plan='personal' then 0.9 else 1 end
        * case when cycle='month' then 1 else 12 end))
      into requested,amount,valid,due from public.modules where id = any(selection);
    if cardinality(requested) is distinct from cardinality(selection) or valid is not true then
      raise exception 'Invalid modules or missing dependencies';
    end if;
    if 'automation'=any(selection) and not (selection && array['inventory','fees','projects']) then
      raise exception 'Automation needs inventory, student fees or projects';
    end if;
    if selection <@ array['ai','automation'] then
      raise exception 'Choose a business module for the assistant to analyze';
    end if;
    if due not between 1 and 999999 or (expected is not null and expected <> due) then
      raise exception 'Recheck the current total';
    end if;
    if starting_trial then
      if exists(select from public.businesses where owner_id=buyer and trial_started_at is not null) then
        raise exception 'Your account has already used its free trial. Choose a subscription to continue.';
      end if;
      insert into public.businesses(owner_id,name,industry,modules,monthly,status,plan,billing_unit,billing_count,
         cycle_total,trial_started_at,trial_ends_at)
        values(buyer,trim(workspace_name),trim(sector),requested,amount,'active',chosen_plan,cycle,periods,
         due,now(),now()+interval '168 hours') returning * into tenant;
      perform erp_private.initial_settings(tenant.id,details);
      insert into erp_private.audit(actor,business_id,action) values(buyer,tenant.id,'trial.start');
      return jsonb_build_object('id',tenant.id,'business_id',tenant.id,'trial_ends_at',tenant.trial_ends_at);
    end if;
    select * into quote from erp_private.quotes where owner_id=buyer and business_id is null
      and business_name=trim(workspace_name) and industry=trim(sector) and settings=details
      and plan=chosen_plan and billing_unit=cycle and billing_count=periods and cycle_total=due
      and requested=modules and monthly=amount and subscription is null
      and created_at>now()-interval '30 minutes' order by created_at desc limit 1;
    if not found then
      if (select count(*) from erp_private.quotes where owner_id=buyer and created_at>now()-interval '1 hour')>=20 then
        raise exception 'Checkout limit reached';
      end if;
      insert into erp_private.quotes(owner_id,business_name,industry,modules,monthly,plan,billing_unit,billing_count,cycle_total,settings)
        values (buyer,trim(workspace_name),trim(sector),requested,amount,chosen_plan,cycle,periods,due,details) returning * into quote;
    end if;
  end if;
  return jsonb_build_object('id',quote.id,'monthly',quote.monthly,'due',quote.cycle_total,'modules',quote.modules,
     'name',quote.business_name,'session_id',quote.stripe_session);
end $$;

-- Persist the Stripe session to reuse open links and avoid duplicate charges.
create function public.bind_checkout(quote_id uuid, previous text, current_session_id text)
returns boolean language sql security definer set search_path='' as $$
  update erp_private.quotes set stripe_session=current_session_id
    where id=quote_id and subscription is null and
      (stripe_session is not distinct from previous or stripe_session=current_session_id)
    returning true
$$;
revoke all on function public.begin_checkout(uuid,text,text,text[],integer,text,text,integer,boolean,uuid,jsonb),
  public.bind_checkout(uuid,text,text) from public,anon,authenticated;
grant execute on function public.begin_checkout(uuid,text,text,text[],integer,text,text,integer,boolean,uuid,jsonb),
  public.bind_checkout(uuid,text,text) to service_role;

-- Preserve subscriptions with legacy weekly terms. An unpaid Stripe session
-- cannot shorten a free trial or mark its workspace as paid.
create or replace function public.sync_subscription(
  quote_id uuid, stripe_subscription text, event_id text, event_time bigint,
  paid_monthly integer, enabled boolean, paid_unit text default 'month', paid_count integer default 1
) returns void language plpgsql security definer set search_path = '' as $$
declare
  snapshot erp_private.quotes;
  next_status text := case when enabled then 'active' else 'inactive' end;
begin
  insert into erp_private.events(id) values(event_id) on conflict do nothing;
  if not found then return; end if;
  select * into strict snapshot from erp_private.quotes where id = quote_id for update;
  if snapshot.subscription is not null and snapshot.subscription <> stripe_subscription then
    raise exception 'Checkout already bound';
  end if;
  if snapshot.last_event > event_time then return; end if;
  if enabled and (snapshot.cycle_total is distinct from paid_monthly or snapshot.billing_unit is distinct from paid_unit or snapshot.billing_count is distinct from paid_count) then
    raise exception 'Unexpected subscription price';
  end if;
  if snapshot.business_id is null and enabled then
    insert into public.businesses(owner_id,name,industry,modules,monthly,status,plan,billing_unit,billing_count,cycle_total)
      values (snapshot.owner_id,snapshot.business_name,snapshot.industry,snapshot.modules,snapshot.monthly,next_status,snapshot.plan,snapshot.billing_unit,snapshot.billing_count,snapshot.cycle_total)
      returning id into snapshot.business_id;
    perform erp_private.initial_settings(snapshot.business_id,snapshot.settings);
  elsif snapshot.business_id is not null then
    if enabled is not true and snapshot.subscription is null then return; end if;
    update public.businesses set status=next_status,trial_ends_at=null
      where id=snapshot.business_id and owner_id=snapshot.owner_id;
    if not found then raise exception 'Workspace owner mismatch'; end if;
  end if;
  update erp_private.quotes set subscription = stripe_subscription,
    business_id = snapshot.business_id,last_event = event_time where id = quote_id;
  insert into erp_private.audit(business_id,action,resource)
    values (snapshot.business_id,'subscription.' || next_status,event_id);
end $$;
notify pgrst,'reload schema';
