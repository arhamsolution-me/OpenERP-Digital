-- Run on a local test DB after migration 03000. Every mutation is rolled back.
begin;
do $$
declare buyer uuid; q uuid; terms jsonb; paid uuid; appplan text; due integer; token text;
begin
 select id into strict buyer from auth.users limit 1;
 if has_function_privilege('authenticated','public.activate_mega(uuid,text,text,integer)','EXECUTE')
  or has_function_privilege('anon','public.begin_mega_checkout(uuid,text,text,text[],integer,text,jsonb)','EXECUTE')
  then raise exception 'Unsafe grant';end if;
 update public.modules set price=501 where id in ('menu','orders');
 foreach appplan in array array['personal','business'] loop
  due:=case appplan when 'business' then 24048 else 21644 end;
  begin
   perform public.begin_mega_checkout(buyer,'Test','Restaurant','{menu,orders}',due-1,appplan,'{}');
   raise exception using errcode='22000',message='Bad price accepted';
  exception when raise_exception then null;end;
  begin
   perform public.begin_mega_checkout(buyer,'Test','Restaurant','{orders}',due,appplan,'{}');
   raise exception using errcode='22000',message='Missing dependency accepted';
  exception when raise_exception then null;end;
  terms:=public.begin_mega_checkout(buyer,'Test','Restaurant','{menu,orders}',due,appplan,'{}');
  q:=(terms->>'id')::uuid;
  token:='cs_test_'||q;
  assert (terms->>'due')::integer=due;
  assert (public.begin_mega_checkout(buyer,'Test','Restaurant','{orders,menu}',due,appplan,'{}')->>'id')::uuid=q;
  assert public.bind_checkout(q,null,token);
  begin
   perform public.activate_mega(q,'wrong',q::text,due);
   raise exception using errcode='22000',message='Foreign session accepted';
  exception when raise_exception then null;end;
  begin
   perform public.activate_mega(q,token,q::text,due-1);
   raise exception using errcode='22000',message='Underpayment accepted';
  exception when raise_exception then null;end;
  assert (select business_id is null from erp_private.quotes where id=q);
  perform public.activate_mega(q,token,q::text,due);
  select business_id into strict paid from erp_private.quotes where id=q and subscription is null;
  perform public.activate_mega(q,token,q::text,due);
  perform public.activate_mega(q,token,q::text||'_again',due);
  assert (select business_id=paid from erp_private.quotes where id=q);
  assert exists(select from public.businesses where id=paid and plan=appplan and billing_unit='once'
   and billing_count=1 and cycle_total=due and storage_mode='desktop' and status='active'
   and owner_id=buyer and trial_ends_at is null and modules='{menu,orders}');
 end loop;
end $$;
rollback;
