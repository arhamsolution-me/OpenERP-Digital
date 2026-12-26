create function erp_private.mega_list_price(workspace uuid,selection text[],chosen_plan text,cycle text,periods integer,expected integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 requested text[]; valid boolean; amount bigint; due bigint;
begin
 if chosen_plan is null or chosen_plan not in ('business','personal') or cycle is null or cycle not in ('month','year')
   or periods is null or periods not between 1 and (case cycle when 'year' then 3 else 36 end)
   or coalesce(cardinality(selection),0) not between 1 and 100 or 'ai'=any(selection) then
   raise exception 'Invalid module selection, plan or cycle';
 end if;
 select array_agg(id order by id),sum(price),bool_and(requires <@ selection),
   sum(round(price::numeric*periods*case when chosen_plan='personal' then 0.9 else 1 end
      *case when cycle='month' then 1 else 12 end))
   into requested,amount,valid,due from public.modules where id=any(selection);
 if cardinality(requested) is distinct from cardinality(selection) or valid is not true then
    raise exception 'Invalid modules or missing dependencies';
 end if;
 if 'automation'=any(selection) and not (selection && array['inventory','fees','projects']) then
    raise exception 'Automation needs inventory, student fees or projects';
 end if;
 if due not between 1 and 999999 or expected is distinct from due then
   raise exception 'Refresh the catalog and check your plan price';
 end if;
 if chosen_plan='personal' and (exists(select from erp_private.members where business_id=workspace)
     or exists(select from erp_private.invites where business_id=workspace and expires_at>now())) then
   raise exception 'Remove team members and pending invitations before switching to Personal';
 end if;
 return jsonb_build_object('modules',requested,'monthly',amount,'cycle_total',due,'plan',chosen_plan,
   'billing_unit',cycle,'billing_count',periods);
end $$;
revoke all on function erp_private.mega_list_price(uuid,text[],text,text,integer,integer) from public,anon,authenticated;

-- Mega purchases retain an immutable paid quote, without a subscription ID.
alter table public.businesses drop constraint businesses_billing_unit_check,
  add constraint businesses_billing_unit_check check (billing_unit in ('week','month','year') or
    (billing_unit='once' and billing_count=1 and storage_mode='desktop' and trial_started_at is null
     and trial_ends_at is null and cycle_total is not null and pending_plan is null));
alter table erp_private.quotes drop constraint quotes_billing_unit_check,
  add constraint quotes_billing_unit_check check (billing_unit in ('week','month','year') or
    (billing_unit='once' and billing_count=1 and subscription is null and cycle_total is not null));

create function public.begin_mega_checkout(
  buyer uuid, workspace_name text, sector text, selection text[], expected integer,
  chosen_plan text, details jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare q erp_private.quotes; terms jsonb; requested text[];
begin
  if buyer is null or workspace_name is null or sector is null or length(trim(workspace_name)) not between 1 and 100
    or length(trim(sector)) not between 1 and 80 or jsonb_typeof(details) is distinct from 'object'
    or length(details::text)>8192 or length(details->>'phone')>40 or length(details->>'email')>254
    or length(details->>'address')>500 or length(details->>'timezone')>80 or length(details->>'website')>500
    or length(details->>'receipt_footer')>500 or length(details->>'country')>100 or length(details->>'city')>100
    or length(details->>'postal_code')>24 or length(details->>'legal_name')>200 or length(details->>'billing_email')>254
    or length(details->>'team_size')>40 or nullif(details->>'website','') !~ '^https?://[^[:space:]]+$'
    or nullif(details->>'email','') !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+$'
    or nullif(details->>'billing_email','') !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+$' then
    raise exception 'Check business details';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(buyer::text,1));
  -- Only use the shared pricing validator for calculation. 24 x 0.9 = 21.6,
  -- rounded per module. No recurring interval is persisted or sent to Stripe.
  terms:=erp_private.mega_list_price(null,selection,chosen_plan,'month',24,expected);
  requested:=array(select jsonb_array_elements_text(terms->'modules'));
  select * into q from erp_private.quotes where owner_id=buyer and business_name=trim(workspace_name)
    and industry=trim(sector) and settings=details and plan=chosen_plan and billing_unit='once'
    and modules=requested and cycle_total=expected and business_id is null and created_at>now()-interval '25 hours'
    order by created_at desc limit 1;
  if not found then
    if (select count(*) from erp_private.quotes where owner_id=buyer and created_at>now()-interval '1 hour')>=20 then
      raise exception 'Checkout limit reached';
    end if;
    insert into erp_private.quotes(owner_id,business_name,industry,modules,monthly,plan,billing_unit,billing_count,cycle_total,settings)
      values(buyer,trim(workspace_name),trim(sector),requested,(terms->>'monthly')::integer,chosen_plan,'once',1,expected,details)
      returning * into q;
  end if;
  return jsonb_build_object('id',q.id,'due',q.cycle_total,'modules',q.modules,'name',q.business_name,'session_id',q.stripe_session);
end $$;

create function public.activate_mega(quote_id uuid, session_id text, event_id text, paid_total integer)
returns void language plpgsql security definer set search_path='' as $$
declare q erp_private.quotes; workspace uuid;
begin
  select * into strict q from erp_private.quotes where id=quote_id for update;
  if q.billing_unit<>'once' or q.subscription is not null or q.stripe_session is null or
     q.stripe_session is distinct from session_id or q.cycle_total is distinct from paid_total then
    raise exception 'Invalid Mega payment';
  end if;
  if q.business_id is not null then return;end if;
  insert into erp_private.events(id) values(event_id) on conflict do nothing;
  if not found then return;end if;
  insert into public.businesses(owner_id,name,industry,modules,monthly,status,plan,billing_unit,billing_count,cycle_total,storage_mode)
    values(q.owner_id,q.business_name,q.industry,q.modules,q.monthly,'active',q.plan,'once',1,q.cycle_total,'desktop')
    returning id into workspace;
  perform erp_private.initial_settings(workspace,q.settings);
  update erp_private.quotes set business_id=workspace where id=q.id;
  insert into erp_private.audit(business_id,action,resource) values(workspace,'mega.paid',event_id);
end $$;

revoke all on function public.begin_mega_checkout(uuid,text,text,text[],integer,text,jsonb),
 public.activate_mega(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.begin_mega_checkout(uuid,text,text,text[],integer,text,jsonb),
 public.activate_mega(uuid,text,text,integer) to service_role;
notify pgrst,'reload schema';

