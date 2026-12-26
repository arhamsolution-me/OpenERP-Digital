create table erp_private.quotes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  business_name text not null,
  industry text not null,
  modules text[] not null,
  monthly integer not null,
  created_at timestamptz not null default now(),
  subscription text unique,
  business_id uuid unique references public.businesses(id),
  last_event bigint
);
create index on erp_private.quotes(owner_id,created_at desc);
create table erp_private.events (
  id text primary key,
  received_at timestamptz not null default now()
);

-- Only the authenticated edge handler calls this. Clients cannot write an
-- entitlement or substitute a price. Reuse the quote for duplicate clicks.
create function public.begin_checkout(
  buyer uuid, workspace_name text, sector text, selection text[], expected integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  requested text[];
  amount integer;
  valid boolean;
  quote_id uuid;
begin
  if workspace_name is null or sector is null or length(trim(workspace_name)) not between 1 and 100
    or length(trim(sector)) not between 1 and 80 or coalesce(cardinality(selection),0) not between 1 and 100 then
    raise exception 'Invalid business details';
  end if;
  select array_agg(id order by id),sum(price),bool_and(requires <@ selection)
    into requested,amount,valid from public.modules where id = any(selection);
  if cardinality(requested) is distinct from cardinality(selection) or valid is not true then
    raise exception 'Invalid modules or missing dependencies';
  end if;
  if 'automation'=any(selection) and not (selection && array['inventory','fees','projects']) then
    raise exception 'Automation needs inventory, student fees or projects';
  end if;
  if selection <@ array['ai','automation'] then
    raise exception 'Choose a business module for the assistant to analyze';
  end if;
  if amount > 999999 or (expected is not null and expected <> amount) then
    raise exception 'Recheck the current total';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(buyer::text,1));
  select id into quote_id from erp_private.quotes where owner_id = buyer
    and business_name = trim(workspace_name) and industry = trim(sector)
    and requested = modules and monthly = amount and subscription is null
    and created_at > now() - interval '30 minutes'
    order by created_at desc limit 1;
  if quote_id is null then
    if (select count(*) from erp_private.quotes where owner_id = buyer
        and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'Checkout limit reached';
    end if;
    insert into erp_private.quotes(owner_id,business_name,industry,modules,monthly)
      values (buyer,trim(workspace_name),trim(sector),requested,amount) returning id into quote_id;
  end if;
  return jsonb_build_object('id',quote_id,'monthly',amount,'modules',requested);
end $$;

-- A signed Stripe event is verified outside the database and the corresponding
-- current subscription is retrieved from Stripe. Changes commit atomically.
create function public.sync_subscription(
  quote_id uuid, stripe_subscription text, event_id text, event_time bigint,
  paid_monthly integer, enabled boolean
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
  if enabled and snapshot.monthly is distinct from paid_monthly then
    raise exception 'Unexpected subscription price';
  end if;
  if snapshot.business_id is null and enabled then
    insert into public.businesses(owner_id,name,industry,modules,monthly,status)
      values (snapshot.owner_id,snapshot.business_name,snapshot.industry,snapshot.modules,snapshot.monthly,next_status)
      returning id into snapshot.business_id;
  elsif snapshot.business_id is not null then
    update public.businesses set status = next_status where id = snapshot.business_id;
  end if;
  update erp_private.quotes set subscription = stripe_subscription,
    business_id = snapshot.business_id,last_event = event_time where id = quote_id;
  insert into erp_private.audit(business_id,action,resource)
    values (snapshot.business_id,'subscription.' || next_status,event_id);
end $$;

create function public.reserve_assistant_request(buyer uuid,workspace uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select from public.businesses b left join erp_private.members m
      on b.id = m.business_id and m.user_id = buyer
    where b.id = workspace and b.status = 'active' and 'ai' = any(b.modules)
      and (b.owner_id = buyer or m.role = 'manager')
  ) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(workspace::text,2));
  if (select count(*) from erp_private.audit where business_id = workspace
      and action = 'ai.request' and at > now() - interval '24 hours') >= 100 then return false; end if;
  insert into erp_private.audit(actor,business_id,action) values (buyer,workspace,'ai.request');
  return true;
end $$;

revoke all on function public.begin_checkout(uuid,text,text,text[],integer),
  public.sync_subscription(uuid,text,text,bigint,integer,boolean),public.reserve_assistant_request(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.begin_checkout(uuid,text,text,text[],integer),
  public.sync_subscription(uuid,text,text,bigint,integer,boolean),public.reserve_assistant_request(uuid,uuid)
  to service_role;
