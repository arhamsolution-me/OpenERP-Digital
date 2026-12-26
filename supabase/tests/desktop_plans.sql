begin;
do $$
declare
 buyer uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); w uuid; q uuid;
 initial_end timestamptz; effective bigint:=floor(extract(epoch from now()+interval '15 days'));
 price integer; due integer; response jsonb; change text;
begin
 if has_function_privilege('anon','public.change_trial_plan(uuid,text[],text,text,integer,integer)','execute')
 or has_function_privilege('authenticated','public.prepare_renewal(uuid,uuid,text[],text,text,integer,integer,bigint)','execute')
 or has_function_privilege('authenticated','public.confirm_renewal(uuid,uuid,boolean)','execute')
 or has_function_privilege('authenticated','public.sync_renewal(uuid,text,text,bigint,integer,boolean,text,integer,text,bigint)','execute') then
   raise exception 'Unexpected billing grants';
 end if;
 insert into auth.users(id,email) values(buyer,buyer||'@example.test'),(staff,staff||'@example.test');
 w:=(public.begin_checkout(buyer,'Desktop','Custom',array['employees'],null,'business','month',1,true)->>'business_id')::uuid;
 select trial_ends_at into strict initial_end from public.businesses where id=w and storage_mode='desktop';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',buyer,'aal','aal1')::text,true);
 select m.price into price from public.modules m where id='employees';
 due:=round(price::numeric*12*0.65*0.9); price:=round(price::numeric*0.80);
 begin perform public.change_trial_plan(w,array['employees'],'personal','year',1,due);
   raise sqlstate 'P0004' using message='Allowed without MFA';
 exception when raise_exception then if sqlerrm not like 'Verify your%' then raise;end if;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'aal','aal2')::text,true);
 begin perform public.change_trial_plan(w,array['employees'],'personal','year',1,due);
   raise sqlstate 'P0004' using message='Non-owner succeeded';
 exception when raise_exception then if sqlerrm not like 'Only the owner%' then raise;end if;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',buyer,'aal','aal2')::text,true);
 begin insert into public.records(business_id,module,data) values(w,'employees','{"name":"Test"}');
   raise sqlstate 'P0004' using message='Desktop wrote to cloud';
 exception when raise_exception then if sqlerrm not like 'Use OpenERP Desktop%' then raise;end if;end;
 begin perform public.change_trial_plan(w,array['employees'],'personal','year',1,1);
   raise sqlstate 'P0004' using message='Underpayment accepted';
 exception when raise_exception then if sqlerrm not like 'Refresh the catalog%' then raise;end if;end;
 begin perform public.change_trial_plan(w,array['attendance'],'personal','year',1,due);
   raise sqlstate 'P0004' using message='Missing dependency accepted';
 exception when raise_exception then if sqlerrm not like 'Invalid modules%' then raise;end if;end;
 insert into erp_private.members values(w,staff,'staff');
 begin perform public.change_trial_plan(w,array['employees'],'personal','year',1,due);
   raise sqlstate 'P0004' using message='Staff stranded';
 exception when raise_exception then if sqlerrm not like 'Remove team%' then raise;end if;end;
 delete from erp_private.members where business_id=w;
 perform public.change_trial_plan(w,array['employees'],'personal','year',1,due);
 if not exists(select from public.businesses where id=w and plan='personal' and cycle_total=due and trial_ends_at=initial_end) then
   raise exception 'Did not retain original workspace and trial deadline';
 end if;
 perform public.change_trial_plan(w,array['employees'],'business','month',1,price);
 q:=(public.begin_checkout(buyer,'Desktop','Custom',array['employees'],price,'business','month',1,false,w)->>'id')::uuid;
 begin perform public.change_trial_plan(w,array['employees'],'personal','year',1,due);
   raise sqlstate 'P0004' using message='Changed terms while checkout in flight';
 exception when raise_exception then if sqlerrm not like 'Checkout has started%' then raise;end if;end;
 perform public.sync_renewal(q,'sub_'||q,'evt1_'||q,1,price,true,'month',1,null,null);
 response:=public.prepare_renewal(buyer,w,array['employees'],'personal','year',1,due,effective);
 change:=response->'change'->>'id';
 if change is null or change<>public.prepare_renewal(buyer,w,array['employees'],'personal','year',1,due,effective)->'change'->>'id' then
   raise exception 'Unstable change ID';
 end if;
 begin insert into erp_private.members values(w,staff,'staff');
   raise sqlstate 'P0004' using message='Seat added during downgrade';
 exception when raise_exception then if sqlerrm not like 'Team access%' then raise;end if;end;
 perform public.confirm_renewal(w,change::uuid,true);
 perform public.sync_renewal(q,'sub_'||q,'evt2_'||q,2,price,true,'month',1,null,null);
 if not exists(select from public.businesses where id=w and plan='business' and pending_plan->>'state'='scheduled') then
   raise exception 'Plan change applied early';
 end if;
 begin perform public.sync_renewal(q,'sub_'||q,'evt3_'||q,3,due,true,'year',1,change,effective-1);
  raise sqlstate 'P0004' using message='Stale invoice accepted';
 exception when raise_exception then if sqlerrm not like 'Renewal invoice%' then raise;end if;end;
 perform public.sync_renewal(q,'sub_'||q,'evt4_'||q,4,null,false,'year',1,change,effective);
 if not exists(select from public.businesses where id=w and plan='business' and status='inactive') then
   raise exception 'Unpaid plan enabled';
 end if;
 perform public.sync_renewal(q,'sub_'||q,'evt5_'||q,5,due,true,'year',1,change,effective);
 perform public.sync_renewal(q,'sub_'||q,'evt5_'||q,5,due,true,'year',1,change,effective);
 if not exists(select from public.businesses where id=w and plan='personal' and cycle_total=due and status='active' and pending_plan is null) then
   raise exception 'New plan missing after renewal';
 end if;
 raise notice 'Verified desktop boundary, MFA, owner checks, seat guards, pricing, checkout lock, renewal idempotency and invoice validation';
end $$;
rollback;


