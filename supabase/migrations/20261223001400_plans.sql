alter table public.businesses add column plan text not null default 'business' check(plan in ('business','personal')), add column billing_unit text not null default 'month' check(billing_unit in ('week','month','year')), add column billing_count integer not null default 1 check (billing_count between 1 and case billing_unit when 'week' then 156 when 'year' then 3 else 36 end), add column cycle_total integer check(cycle_total>0);
update public.businesses set cycle_total=monthly;
alter table erp_private.quotes add column plan text not null default 'business' check(plan in ('business','personal')), add column billing_unit text not null default 'month' check(billing_unit in ('week','month','year')), add column billing_count integer not null default 1 check (billing_count between 1 and case billing_unit when 'week' then 156 when 'year' then 3 else 36 end), add column cycle_total integer check(cycle_total>0);
update erp_private.quotes set cycle_total=monthly;

create function erp_private.require_business_plan() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.businesses where id=new.business_id and plan='personal') then
   raise exception 'Team access requires a Business plan';
 end if;
 return new;
end $$;
create trigger invite_plan before insert or update on erp_private.invites for each row execute function erp_private.require_business_plan();
create trigger member_plan before insert or update on erp_private.members for each row execute function erp_private.require_business_plan();
drop function public.begin_checkout(uuid,text,text,text[],integer);
drop function public.sync_subscription(uuid,text,text,bigint,integer,boolean);
create function public.begin_checkout(
  buyer uuid, workspace_name text, sector text, selection text[], expected integer, chosen_plan text default 'business', cycle text default 'month', periods integer default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  requested text[];
  amount integer; due bigint;
  valid boolean;
  quote_id uuid;
begin
  if workspace_name is null or sector is null or length(trim(workspace_name)) not between 1 and 100
    or length(trim(sector)) not between 1 and 80 or coalesce(cardinality(selection),0) not between 1 and 100 then
    raise exception 'Invalid business details';
  end if;
  if chosen_plan not in ('personal','business') or cycle not in ('week','month','year') or periods not between 1 and (case cycle when 'week' then 156 when 'month' then 36 else 3 end) then
    raise exception 'Invalid plan or cycle';
  end if;
  select array_agg(id order by id),sum(price),bool_and(requires <@ selection),
    sum(round(price::numeric * periods * case when cycle='month' then 1 else 12 end / case when cycle='week' then 52 else 1 end))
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
  perform pg_advisory_xact_lock(hashtextextended(buyer::text,1));
  select id into quote_id from erp_private.quotes where owner_id = buyer
    and business_name = trim(workspace_name) and industry = trim(sector)
    and plan=chosen_plan and billing_unit=cycle and billing_count=periods and cycle_total=due and requested = modules and monthly = amount and subscription is null
    and created_at > now() - interval '30 minutes'
    order by created_at desc limit 1;
  if quote_id is null then
    if (select count(*) from erp_private.quotes where owner_id = buyer
        and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'Checkout limit reached';
    end if;
    insert into erp_private.quotes(owner_id,business_name,industry,modules,monthly,plan,billing_unit,billing_count,cycle_total)
      values (buyer,trim(workspace_name),trim(sector),requested,amount,chosen_plan,cycle,periods,due) returning id into quote_id;
  end if;
  return jsonb_build_object('id',quote_id,'monthly',amount,'due',due,'modules',requested);
end $$;

-- A signed Stripe event is verified outside the database and the corresponding
-- current subscription is retrieved from Stripe. Changes commit atomically.
create function public.sync_subscription(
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
  elsif snapshot.business_id is not null then
    update public.businesses set status = next_status where id = snapshot.business_id;
  end if;
  update erp_private.quotes set subscription = stripe_subscription,
    business_id = snapshot.business_id,last_event = event_time where id = quote_id;
  insert into erp_private.audit(business_id,action,resource)
    values (snapshot.business_id,'subscription.' || next_status,event_id);
end $$;

revoke all on function public.begin_checkout(uuid,text,text,text[],integer,text,text,integer), public.sync_subscription(uuid,text,text,bigint,integer,boolean,text,integer) from public,anon,authenticated;
grant execute on function public.begin_checkout(uuid,text,text,text[],integer,text,text,integer), public.sync_subscription(uuid,text,text,bigint,integer,boolean,text,integer) to service_role;
notify pgrst,'reload schema';

