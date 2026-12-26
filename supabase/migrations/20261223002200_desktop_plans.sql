-- Existing tenants keep all cloud records. Only newly provisioned workspaces
-- use desktop storage. No record payload or attachment is mirrored by this API.
alter table public.businesses add column storage_mode text not null default 'legacy'
 check(storage_mode in ('legacy','desktop')), add column pending_plan jsonb;
alter table public.businesses alter column storage_mode set default 'desktop';

create function erp_private.require_cloud_records() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.businesses where id=coalesce(new.business_id,old.business_id)
    and storage_mode='legacy') then
   raise exception 'Use OpenERP Desktop for business records in this workspace';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger desktop_record_boundary before insert or update or delete on public.records
 for each row execute function erp_private.require_cloud_records();

-- Membership creation and plan changes lock the same workspace. An owner
-- cannot accidentally strand teammates by selecting Personal.
create or replace function erp_private.require_business_plan() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.businesses where id=new.business_id and plan='business'
   and coalesce(pending_plan->>'plan','business')='business'
   and status='active' and (trial_ends_at is null or trial_ends_at>now()) for update;
 if not found then raise exception 'Team access requires an active Business plan'; end if;
 return new;
end $$;

create function erp_private.reprice(workspace uuid,selection text[],chosen_plan text,cycle text,periods integer,expected integer)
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
revoke all on function erp_private.reprice(uuid,text[],text,text,integer,integer) from public,anon,authenticated;

create function public.change_trial_plan(workspace uuid,selection text[],chosen_plan text,cycle text,periods integer,expected integer)
returns public.businesses language plpgsql security definer set search_path='' as $$
declare tenant public.businesses; terms jsonb;
begin
 if auth.uid() is null or public.checkout_verified() is distinct from true then
   raise exception 'Verify your authenticator before changing the plan';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,1));
 select * into tenant from public.businesses where id=workspace and owner_id=auth.uid()
   and status='active' and trial_ends_at is not null for update;
 if not found then raise exception 'Only the owner can change a trial workspace';end if;
 -- A Stripe session could still be chargeable even after the browser closes.
 if exists(select from erp_private.quotes where business_id=workspace) then
   raise exception 'Checkout has started. Complete payment before changing your plan';
 end if;
 terms:=erp_private.reprice(workspace,selection,chosen_plan,cycle,periods,expected);
 update public.businesses set modules=array(select jsonb_array_elements_text(terms->'modules')),
   plan=chosen_plan,billing_unit=cycle,billing_count=periods,cycle_total=expected,monthly=(terms->>'monthly')::integer
   where id=workspace returning * into tenant;
 insert into erp_private.audit(business_id,action,resource) values(workspace,'plan.trial',terms::text);
 return tenant;
end $$;
revoke all on function public.change_trial_plan(uuid,text[],text,text,integer,integer) from public,anon;
grant execute on function public.change_trial_plan(uuid,text[],text,text,integer,integer) to authenticated;

-- Paid changes are initiated by the verified checkout edge function. The
-- subscription identifier never comes from the browser. A staged change keeps
-- its ID across retries until Stripe acknowledges it or rejects it.
create function public.prepare_renewal(buyer uuid,workspace uuid,selection text[],chosen_plan text,
 cycle text,periods integer,expected integer,effective bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tenant public.businesses; quote erp_private.quotes; terms jsonb; change jsonb;
begin
 select * into quote from erp_private.quotes where business_id=workspace and owner_id=buyer and subscription is not null for update;
 if not found then raise exception 'No linked Stripe subscription for this owner';end if;
 select * into tenant from public.businesses where id=workspace and owner_id=buyer and status='active' and trial_ends_at is null for update;
 if not found then raise exception 'Only an active subscription can be changed';end if;
 terms:=erp_private.reprice(workspace,selection,chosen_plan,cycle,periods,expected);
 if tenant.modules=array(select jsonb_array_elements_text(terms->'modules')) and tenant.plan=chosen_plan
   and tenant.billing_unit=cycle and tenant.billing_count=periods and tenant.cycle_total=expected then
   raise exception 'This plan is already active';
 end if;
 change:=tenant.pending_plan;
 if change is not null then
   if not (change @> terms) or change->>'state'<>'preparing' then
     raise exception 'A plan change is already scheduled or in progress';
   end if;
   if effective is not null and to_timestamp(effective)<>(change->>'effective_at')::timestamptz then
     raise exception 'The renewal date changed. Contact support before retrying';
   end if;
 elsif effective is not null then
   if to_timestamp(effective) < now()+interval '10 minutes' then
     raise exception 'Too close to renewal. Retry after the next payment';
   end if;
   change:=terms||jsonb_build_object('id',gen_random_uuid(),'effective_at',to_timestamp(effective),'state','preparing');
   update public.businesses set pending_plan=change where id=workspace;
   insert into erp_private.audit(actor,business_id,action,resource) values(buyer,workspace,'plan.request',change::text);
 end if;
 return jsonb_build_object('quote_id',quote.id,'subscription',quote.subscription,'change',change,
   'current_amount',quote.cycle_total,'current_unit',quote.billing_unit,'current_count',quote.billing_count);
end $$;

create function public.confirm_renewal(workspace uuid,change_id uuid,scheduled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare change jsonb;
begin
 select pending_plan into change from public.businesses where id=workspace and pending_plan->>'id'=change_id::text for update;
 if not found then raise exception 'No matching pending change';end if;
 if change->>'state'='scheduled' then return change;end if;
 if scheduled is true then change:=change||'{"state":"scheduled"}'::jsonb;
 elsif scheduled is false then change:=null;
 else raise exception 'Invalid confirmation'; end if;
 update public.businesses set pending_plan=change where id=workspace;
 insert into erp_private.audit(business_id,action,resource) values(workspace,case when scheduled then 'plan.scheduled' else 'plan.failed' end,change_id::text);
 return change;
end $$;

-- Never grant newly scheduled modules from an old invoice, even if both plans
-- cost the same. The paid invoice and price must belong to the new phase.
create function public.sync_renewal(quote_id uuid,stripe_subscription text,event_id text,event_time bigint,
 paid_monthly integer,enabled boolean,paid_unit text,paid_count integer,change_id text,period_start bigint)
returns void language plpgsql security definer set search_path='' as $$
declare snapshot erp_private.quotes; change jsonb; new_modules text[];
begin
 select * into strict snapshot from erp_private.quotes where id=quote_id for update;
 if snapshot.last_event>event_time or exists(select from erp_private.events where id=event_id) then return; end if;
 if enabled and snapshot.subscription=stripe_subscription and change_id is not null then
   select pending_plan into change from public.businesses where id=snapshot.business_id for update;
   if change->>'id'=change_id then
     if period_start is null or to_timestamp(period_start)<(change->>'effective_at')::timestamptz
       or paid_monthly is distinct from (change->>'cycle_total')::integer
       or paid_unit is distinct from change->>'billing_unit' or paid_count is distinct from (change->>'billing_count')::integer then
       raise exception 'Renewal invoice does not match the scheduled plan';
     end if;
     new_modules:=array(select jsonb_array_elements_text(change->'modules'));
     update erp_private.quotes set modules=new_modules,monthly=(change->>'monthly')::integer,plan=change->>'plan',
       billing_unit=paid_unit,billing_count=paid_count,cycle_total=paid_monthly where id=quote_id;
     update public.businesses set modules=new_modules,monthly=(change->>'monthly')::integer,plan=change->>'plan',
       billing_unit=paid_unit,billing_count=paid_count,cycle_total=paid_monthly,pending_plan=null where id=snapshot.business_id;
     insert into erp_private.audit(business_id,action,resource) values(snapshot.business_id,'plan.renewed',change_id);
   end if;
 end if;
 perform public.sync_subscription(quote_id,stripe_subscription,event_id,event_time,paid_monthly,enabled,paid_unit,paid_count);
end $$;
revoke all on function public.prepare_renewal(uuid,uuid,text[],text,text,integer,integer,bigint),
 public.confirm_renewal(uuid,uuid,boolean),public.sync_renewal(uuid,text,text,bigint,integer,boolean,text,integer,text,bigint)
 from public,anon,authenticated;
grant execute on function public.prepare_renewal(uuid,uuid,text[],text,text,integer,integer,bigint),
 public.confirm_renewal(uuid,uuid,boolean),public.sync_renewal(uuid,text,text,bigint,integer,boolean,text,integer,text,bigint)
 to service_role;
notify pgrst,'reload schema';
