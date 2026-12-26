-- Run only against a local development database with all migrations installed.
-- The fixture and its transactions are discarded at the end.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-4000-a000-000000000001','owner@example.invalid',now()),
 ('00000000-0000-4000-a000-000000000002','staff@example.invalid',now()),
 ('00000000-0000-4000-a000-000000000003','admin@example.invalid',now());
insert into erp_private.admins values ('00000000-0000-4000-a000-000000000003');
set local role service_role;
do $$
declare
  buyer uuid := '00000000-0000-4000-a000-000000000001';
  quote jsonb;
  chosen text[] := '{menu,orders,inventory,billing,employees,recipes,kitchen,ai,purchasing}';
begin
  begin
    perform public.begin_checkout(buyer,'Cafe','Food','{orders}',800);
    raise exception 'Missing prerequisite accepted' using errcode='P0004';
  exception when raise_exception then null; end;
  begin
    perform public.begin_checkout(buyer,'Cafe','Food',chosen,5);
    raise exception 'Price tampering accepted' using errcode='P0004';
  exception when raise_exception then null; end;
  quote := public.begin_checkout(buyer,'Cafe','Food',chosen,5800);
  assert quote = public.begin_checkout(buyer,'Cafe','Food',chosen,5800);
  perform public.sync_subscription((quote->>'id')::uuid,'sub_test','evt_1',1,5800,true);
  perform public.sync_subscription((quote->>'id')::uuid,'sub_test','evt_1',1,5800,true);
  perform public.sync_subscription((quote->>'id')::uuid,'sub_test','evt_2',3,5800,true);
  perform public.sync_subscription((quote->>'id')::uuid,'sub_test','evt_3',2,null,false);
end $$;
reset role;
-- This regression suite exercises the pre-desktop cloud records policies.
update public.businesses set storage_mode='legacy' where owner_id='00000000-0000-4000-a000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-a000-000000000001';
do $$
declare
  workspace uuid;
  beef uuid;
  burger uuid;
  ticket jsonb;
  sale uuid;
begin
  select id into strict workspace from public.businesses where status='active';
  assert public.business_role(workspace) = 'owner';
  assert not public.is_platform_admin();
  begin
    perform public.admin_summary();
    raise exception 'Nonadmin read granted' using errcode='P0004';
  exception when raise_exception then null; end;
  begin
    update public.businesses set modules='{payroll}';
    raise exception 'Unauthorized module change' using errcode='P0004';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.records(business_id,module,data) values (workspace,'expenses','{}');
    raise exception 'Unauthorized service' using errcode='P0004';
  exception when insufficient_privilege or raise_exception then null; end;
  perform public.set_member(workspace,'staff@example.invalid','staff');
  assert exists(select from public.team(workspace) where status='pending');
  insert into public.records(business_id,module,data)
    values (workspace,'employees','{"name":"Example","salary":100}') ;
  insert into public.records(business_id,module,data)
    values (workspace,'inventory','{"name":"Beef","unit":"kg","quantity":0.4,"threshold":0.2}') returning id into beef;
  insert into public.records(business_id,module,data)
    values (workspace,'menu','{"name":"Burger","price":100,"status":"Available"}') returning id into burger;
  insert into public.records(business_id,module,data) values
    (workspace,'recipes',jsonb_build_object('stockId',beef,'itemId',burger,'unit','g','quantity',150));
  ticket := jsonb_build_object(
    'lines',jsonb_build_array(jsonb_build_object('itemId',burger,'name','Burger','price',100,'qty',2)),
    'total',200,'requirements',jsonb_build_object(beef::text,0.3),'status','Queued');
  insert into public.records(business_id,module,data) values(workspace,'orders',ticket) returning id into sale;
  update public.records set data=data||jsonb_build_object('status','Preparing','consumption',data->'requirements') where id=sale;
  update public.records set data=data||'{"status":"Ready"}' where id=sale;
  update public.records set data=data||'{"status":"Completed","payment":"Paid"}' where id=sale;
  begin
    update public.records set data=data||'{"status":"Completed","payment":"Paid"}' where id=sale;
    raise exception 'Duplicate payment' using errcode='P0004';
  exception when raise_exception then null; end;
  assert (public.business_metrics(workspace)->>'paid_order_sales_pkr')::numeric = 200;
  update public.records set data=data||'{"payment":"Refunded"}' where id=sale;
  assert (public.business_metrics(workspace)->>'low_stock_count')::numeric = 1;
  begin
    insert into public.records(business_id,module,data) values(workspace,'orders',ticket);
    raise exception 'Overselling accepted' using errcode='P0004';
  exception when raise_exception then null; end;
  insert into public.records(business_id,module,data) values
    (workspace,'purchasing',jsonb_build_object('stockId',beef,'quantity',1,'amount',250,'status','Received'));
  assert (public.business_metrics(workspace)->>'low_stock_count')::numeric = 0;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-a000-000000000002';
do $$
declare workspace uuid;
begin
  assert not exists(select from public.businesses);
  assert not exists(select from public.records);
  assert public.claim_invitations()=1;
  select id into strict workspace from public.businesses;
  assert public.business_role(workspace)='staff';
  assert exists(select from public.records where module='inventory');
  assert not exists(select from public.records where module='employees');
  delete from public.records where module='inventory';
  assert not found;
  begin
    perform public.set_member(workspace,'staff@example.invalid','manager');
    raise exception 'Unauthorized role change' using errcode='P0004';
  exception when raise_exception then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-a000-000000000003';
do $$
begin
  assert public.is_platform_admin();
  assert jsonb_array_length(public.admin_summary()->'businesses') >= 1;
  assert not exists(select from public.records);
  perform public.admin_set_price('menu',600);
  assert (select price from public.modules where id='menu')=600;
end $$;
rollback;
