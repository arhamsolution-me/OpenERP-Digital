create or replace function public.begin_checkout(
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
    sum(round(price::numeric * periods * (case when chosen_plan='personal' then 0.9 else 1 end) * case when cycle='month' then 1 else 12 end / case when cycle='week' then 52 else 1 end))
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
