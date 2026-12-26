-- The new project is empty. Backfill order lines before applying to populated installations.
alter table public.records add constraint tenant_record unique(business_id,id);
do $$
declare f text;
begin
 foreach f in array array['employee','student','stock','item','table'] loop
 execute format('alter table public.records add column %I uuid generated always as (nullif(data->>%L,'''')::uuid) stored', f||'_id',f||'Id');
 execute format('alter table public.records add foreign key(business_id,%I) references public.records(business_id,id)',f||'_id');
 execute format('create index on public.records(business_id,%I) where %I is not null',f||'_id',f||'_id');
 end loop;
end $$;
create index records_cursor on public.records(business_id,created_at desc,id);
create index records_module_cursor on public.records(business_id,module,created_at desc,id);
create index records_consumption on public.records using gin((data->'consumption')) where module='orders';
create table erp_private.order_lines(
 business_id uuid not null, order_id uuid not null, line_no integer not null,
 item_id uuid not null, quantity numeric not null check(quantity>0), unit_price numeric not null check(unit_price>=0),
 primary key(business_id,order_id,line_no),
 foreign key(business_id,order_id) references public.records(business_id,id) on delete cascade,
 foreign key(business_id,item_id) references public.records(business_id,id));
create index on erp_private.order_lines(business_id,item_id);
create function erp_private.store_lines() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into erp_private.order_lines
 select new.business_id,new.id,n,(v->>'itemId')::uuid,(v->>'qty')::numeric,(v->>'price')::numeric
 from jsonb_array_elements(new.data->'lines') with ordinality as l(v,n);
 return new;
end $$;
create trigger store_lines after insert on public.records for each row when(new.module='orders') execute function erp_private.store_lines();
insert into erp_private.order_lines
 select r.business_id,r.id,n,(v->>'itemId')::uuid,(v->>'qty')::numeric,(v->>'price')::numeric
 from public.records r cross join lateral jsonb_array_elements(r.data->'lines') with ordinality as l(v,n) where r.module='orders';
create or replace function erp_private.balance(workspace uuid,item text) returns numeric language sql set search_path='' as $$
 select sum(q) from (
 select (data->>'quantity')::numeric q from public.records where business_id=workspace and id=item::uuid and module='inventory'
 union all select (data->>'quantity')::numeric from public.records where business_id=workspace and stock_id=item::uuid and module='purchasing' and data->>'status'='Received'
 union all select -(data->'consumption'->>item)::numeric from public.records where business_id=workspace and module='orders' and data->'consumption' ? item
 ) movements
$$;
