create unique index one_open_ticket on public.records (business_id,(data->>'tableId'))
  where module='orders' and data->>'tableId' <> '' and data->>'status' not in ('Completed','Cancelled');
create unique index one_payroll on public.records (business_id,(data->>'employeeId'),(data->>'month'))
  where module='payroll';
create unique index daily_attendance on public.records (business_id,(data->>'employeeId'),(data->>'date'))
  where module='attendance';
create unique index recipe_ingredient on public.records (business_id,(data->>'itemId'),(data->>'stockId'))
  where module='recipes';
create unique index admission_number on public.records (business_id,lower(data->>'code'))
  where module='students';
create unique index one_rule on public.records (business_id,(data->>'rule'))
  where module='automation';
create unique index menu_product on public.records (business_id,lower(data->>'category'),lower(data->>'name'))
  where module='menu';
create unique index contact_email on public.records (business_id,lower(data->>'email'))
  where module='crm';
create unique index named_resource on public.records (business_id,module,lower(data->>'name'))
  where module in ('inventory','tables');

create function erp_private.balance(workspace uuid, item text) returns numeric
language sql set search_path = '' as $$
  select sum(case
    when module='inventory' and id::text=item then (data->>'quantity')::numeric
    when module='purchasing' and data->>'stockId'=item and data->>'status'='Received'
      then (data->>'quantity')::numeric
    when module='orders' then -(data->'consumption'->>item)::numeric
  end) from public.records where business_id=workspace and module in ('inventory','orders','purchasing')
$$;

create function erp_private.check_cart(workspace uuid, ticket jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  line jsonb;
  item jsonb;
  link record;
  stock text;
  quantity numeric;
  needed jsonb := '{}';
  total numeric := 0;
begin
  if coalesce(jsonb_array_length(ticket->'lines'),0) not between 1 and 500 then
    raise exception 'Choose at least one menu item';
  end if;
  for line in select value from jsonb_array_elements(ticket->'lines') loop
    select data into item from public.records where business_id=workspace
      and module='menu' and id=(line->>'itemId')::uuid;
    if item is null or item->>'status' is distinct from 'Available'
      or item->'price' is distinct from line->'price' or item->'name' is distinct from line->'name'
      or jsonb_typeof(line->'qty') is distinct from 'number' or (line->>'qty')::numeric < 1
      or (line->>'qty')::numeric <> trunc((line->>'qty')::numeric) then
      raise exception 'Menu item changed. Refresh the order.';
    end if;
    total := total + (item->>'price')::numeric * (line->>'qty')::numeric;
    stock := nullif(item->>'stockId','');
    if stock is not null then
      quantity := coalesce((needed->>stock)::numeric,0) + (line->>'qty')::numeric;
      needed := jsonb_set(needed,array[stock],to_jsonb(quantity));
    else
      for link in
        select r.data as ingredient,s.data as inventory from public.records r join public.records s
          on s.business_id=workspace and s.module='inventory' and s.id=(r.data->>'stockId')::uuid
        where r.business_id=workspace and r.module='recipes' and r.data->>'itemId'=line->>'itemId'
      loop
        stock := link.ingredient->>'stockId';
        quantity := (line->>'qty')::numeric * (link.ingredient->>'quantity')::numeric
          * case when link.ingredient->>'unit' in ('kg','L') then 1000 else 1 end
          / case when link.inventory->>'unit' in ('kg','L') then 1000 else 1 end;
        quantity := round(coalesce((needed->>stock)::numeric,0) + quantity,6);
        needed := jsonb_set(needed,array[stock],to_jsonb(quantity));
      end loop;
    end if;
  end loop;
  if ticket->'total' is distinct from to_jsonb(total) or ticket->'requirements' is distinct from needed then
    raise exception 'Price or stock requirements changed. Refresh the order.';
  end if;
end $$;

create function erp_private.validate_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  workspace uuid := coalesce(new.business_id,old.business_id);
  feature text := coalesce(new.module,old.module);
  state text := new.data->>'status';
  previous text := old.data->>'status';
  enabled text[];
  link record;
  item_unit text;
  difference numeric;
begin
  if not erp_private.can_access(workspace,feature,tg_op='DELETE') then
    raise exception 'Access denied';
  end if;
  -- Serialize inventory-affecting writes per workspace. All balance reads are
  -- made after obtaining the lock, including retries from other terminals.
  perform pg_advisory_xact_lock(hashtextextended(workspace::text,3));
  select modules into enabled from public.businesses where id=workspace;
  if tg_op <> 'INSERT' and (
    (feature in ('fees','payroll') and previous='Paid')
    or (feature='purchasing' and previous='Received')
    or (feature in ('orders','billing') and tg_op='DELETE')
  ) then raise exception 'Posted records cannot be changed'; end if;
  if tg_op='DELETE' then
    if exists (select from public.records where business_id=workspace and id<>old.id and
      (old.id::text in (data->>'employeeId',data->>'studentId',data->>'stockId',data->>'itemId',data->>'tableId')
       or data->'lines' @> jsonb_build_array(jsonb_build_object('itemId',old.id))
       or data->'requirements' ? old.id::text)) then
      raise exception 'This record is linked to other records';
    end if;
    return old;
  end if;
  for link in select * from (values
    ('stockId','inventory',feature in ('recipes','purchasing')),
    ('itemId','menu',feature='recipes'),
    ('tableId','tables',false),
    ('employeeId','employees',feature in ('payroll','attendance')),
    ('studentId','students',feature='fees')
  ) as refs(field,kind,required) loop
    if (link.required or nullif(new.data->>link.field,'') is not null)
      and not exists(select from public.records where business_id=workspace
        and module=link.kind and id=nullif(new.data->>link.field,'')::uuid) then
      raise exception 'Missing linked record for %',link.kind;
    end if;
  end loop;
  if feature in ('inventory','recipes','purchasing') and
    (jsonb_typeof(new.data->'quantity') is distinct from 'number'
     or (new.data->>'quantity')::numeric < 0
     or (feature<>'inventory' and (new.data->>'quantity')::numeric=0)) then
    raise exception 'Invalid quantity';
  end if;
  if feature='automation' and ((new.data->>'rule' in ('inventory','fees','projects')
      and new.data->>'rule'=any(enabled) and jsonb_typeof(new.data->'active')='boolean') is not true) then
    raise exception 'Unsupported automation rule';
  end if;
  if feature='inventory' and ((new.data->>'unit' in ('kg','g','L','ml','pcs')
      and jsonb_typeof(new.data->'threshold')='number' and (new.data->>'threshold')::numeric>=0) is not true) then
    raise exception 'Check units and reorder threshold';
  end if;
  if feature in ('fees','expenses','payroll','purchasing') and
    (jsonb_typeof(new.data->'amount') is distinct from 'number' or (new.data->>'amount')::numeric<0) then
    raise exception 'Invalid amount';
  end if;
  if feature='payroll' and ((new.data->>'base')::numeric + (new.data->>'bonus')::numeric
      - (new.data->>'deduction')::numeric) is distinct from (new.data->>'amount')::numeric then
    raise exception 'Check net pay';
  end if;
  if feature='inventory' and tg_op='UPDATE' then
    difference := (new.data->>'quantity')::numeric - (old.data->>'quantity')::numeric;
    if erp_private.balance(workspace,new.id::text) + difference < 0 then
      raise exception 'Stock would become negative';
    end if;
    if new.data->'unit' is distinct from old.data->'unit' and exists(
      select from public.records where business_id=workspace and
      (data->>'stockId'=new.id::text or data->'requirements' ? new.id::text)
    ) then raise exception 'Linked stock units cannot change'; end if;
  elsif feature='menu' then
    if jsonb_typeof(new.data->'price') is distinct from 'number' or (new.data->>'price')::numeric < 0 then
      raise exception 'Invalid price';
    end if;
    if nullif(new.data->>'stockId','') is not null and exists(
      select from public.records where business_id=workspace and module='recipes' and data->>'itemId'=new.id::text
    ) then raise exception 'Remove the recipe before linking direct stock'; end if;
  elsif feature='recipes' then
    if exists(select from public.records where business_id=workspace and module='menu'
      and id=(new.data->>'itemId')::uuid and nullif(data->>'stockId','') is not null) then
      raise exception 'This menu item already consumes direct stock';
    end if;
    select data->>'unit' into item_unit from public.records where business_id=workspace
      and module='inventory' and id=(new.data->>'stockId')::uuid;
    if (new.data->>'unit'=item_unit or (new.data->>'unit' in ('kg','g') and item_unit in ('kg','g'))
      or (new.data->>'unit' in ('L','ml') and item_unit in ('L','ml'))) is not true then
      raise exception 'Incompatible recipe units';
    end if;
  end if;

  if feature in ('billing','orders') and old.data->>'payment'='Paid' then
    if new.data->>'payment' is distinct from 'Refunded'
      or new.data - 'payment' - 'refundedAt' <> old.data - 'payment' - 'refundedAt' then
      raise exception 'Payment already recorded';
    end if;
    return new;
  end if;
  if feature='billing' and (tg_op <> 'INSERT' or new.data->>'payment' is distinct from 'Paid'
    or jsonb_typeof(new.data->'amount') is distinct from 'number' or (new.data->>'amount')::numeric<=0) then
    raise exception 'Invalid receipt';
  end if;
  if feature='orders' then
    if tg_op='INSERT' then
      perform erp_private.check_cart(workspace,new.data);
      if state is distinct from (case when 'kitchen'=any(enabled) then 'Queued' else 'Ready' end) then
        raise exception 'Invalid initial order status';
      end if;
    else
      if (new.data - array['status','consumption','payment','paidAt','method']) <>
         (old.data - array['status','consumption','payment','paidAt','method']) then
        raise exception 'Order details cannot change';
      end if;
      if ((previous='Queued' and state in ('Preparing','Cancelled'))
        or (previous='Preparing' and state in ('Ready','Cancelled'))
        or (previous='Ready' and state in ('Completed','Cancelled'))) is not true then
        raise exception 'Order status changed. Refresh the order.';
      end if;
    end if;
    if state='Completed' and 'billing'=any(enabled) then
      if new.data->>'payment' is distinct from 'Paid' then raise exception 'Record a payment first'; end if;
    elsif new.data ? 'payment' then raise exception 'Payment unavailable'; end if;
    if state='Queued' or (state='Cancelled' and previous='Queued') then
      if new.data ? 'consumption' then raise exception 'Order not prepared yet'; end if;
    elsif new.data->'consumption' is distinct from new.data->'requirements' then
      raise exception 'Invalid stock movement';
    end if;
    if tg_op='INSERT' or state='Preparing' then
      for link in select * from jsonb_each_text(new.data->'requirements') loop
        if coalesce(erp_private.balance(workspace,link.key),-1)<link.value::numeric then
          raise exception 'Insufficient stock. Refresh before continuing.';
        end if;
      end loop;
    end if;
  end if;
  return new;
end $$;
create trigger validate_record before insert or update or delete on public.records
for each row execute function erp_private.validate_record();
