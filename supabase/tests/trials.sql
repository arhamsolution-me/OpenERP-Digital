-- Exercise checkout and access atomically. No Stripe calls or permanent rows.
begin;
do $$
declare
 personal_total integer; business_total integer; buyer_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
 w uuid; q uuid; result jsonb; sub_id text:='sub_'||buyer_id;
begin
 select round(price*0.80*0.90),round(price*0.80) into strict personal_total,business_total from public.modules where id='employees';
 insert into auth.users(id,email) values(buyer_id,buyer_id||'@example.test'),(other_id,other_id||'@example.test');
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',buyer_id,'aal','aal1')::text,true);
 if has_function_privilege('authenticated','public.begin_checkout(uuid,text,text,text[],integer,text,text,integer,boolean,uuid,jsonb)','execute') then
   raise exception 'Direct trial grant exposed';
 end if;
 begin
   perform public.begin_checkout(buyer_id,'Test','Custom',array['employees'],null,'business','week',1,true);
   raise sqlstate 'P0004' using message='Weekly plan allowed';
 exception when raise_exception then if sqlerrm<>'Invalid plan or cycle' then raise; end if; end;
 begin
   perform public.begin_checkout(buyer_id,'Test','Custom',array['attendance'],null,'business','month',1,true);
   raise sqlstate 'P0004' using message='Invalid cart allowed';
 exception when raise_exception then if sqlerrm<>'Invalid modules or missing dependencies' then raise; end if; end;
 result:=public.begin_checkout(buyer_id,'Test','Custom',array['employees'],personal_total,'personal','month',1,true,null,'{"phone":"12345"}');
 w:=(result->>'business_id')::uuid;
 if (result->>'trial_ends_at')::timestamptz is distinct from now()+interval '168 hours' or
    not erp_private.can_access(w,'employees') or erp_private.can_access(w,'attendance')
    or not exists(select from public.business_settings where business_id=w and phone='12345') then
    raise exception 'Trial provisioning failed';
 end if;
 begin
   perform public.begin_checkout(buyer_id,'Test2','Custom',array['employees'],business_total,'business','month',1,true);
   raise sqlstate 'P0004' using message='Trial extended';
 exception when raise_exception then if sqlerrm not like 'Your account has already%' then raise; end if; end;
 begin
   perform public.begin_checkout(other_id,'Test','Custom',array['employees'],personal_total,'personal','month',1,false,w);
   raise sqlstate 'P0004' using message='Cross tenant conversion allowed';
 exception when raise_exception then if sqlerrm not like 'Check the original%' then raise; end if; end;
 result:=public.begin_checkout(buyer_id,'Test','Custom',array['employees'],personal_total,'personal','month',1,false,w);
 q:=(result->>'id')::uuid;
 if public.bind_checkout(q,null,'session_'||buyer_id) is not true then raise exception 'Failed to bind payment'; end if;
 perform public.sync_subscription(q,sub_id,sub_id||'pending',1,null,false);
 if not erp_private.can_access(w,'employees') then raise exception 'Pending payment interrupted trial'; end if;
 update public.businesses set trial_started_at=now()-interval '168 hours',trial_ends_at=now() where id=w;
 if erp_private.can_access(w,'employees') or public.business_role(w) is distinct from 'owner' then
   raise exception 'Trial boundary failure';
 end if;
 result:=public.begin_checkout(buyer_id,'Test','Custom',array['employees'],personal_total,'personal','month',1,false,w);
 if (result->>'id')::uuid is distinct from q or result->>'session_id' is distinct from 'session_'||buyer_id then
   raise exception 'Duplicate checkout';
 end if;
 begin
   perform public.sync_subscription(q,sub_id,sub_id||'wrong',2,100,true);
   raise sqlstate 'P0004' using message='Wrong amount accepted';
 exception when raise_exception then if sqlerrm<>'Unexpected subscription price' then raise; end if; end;
 perform public.sync_subscription(q,sub_id,sub_id||'paid',3,personal_total,true);
 if not erp_private.can_access(w,'employees') or (select count(*) from public.businesses where owner_id=buyer_id)<>1
    or not exists(select from public.businesses where id=w and trial_started_at is not null and trial_ends_at is null)
    or not exists(select from public.business_settings where business_id=w and phone='12345') then
    raise exception 'In-place conversion failed';
 end if;
 perform public.sync_subscription(q,sub_id,sub_id||'cancelled',4,null,false);
 if erp_private.can_access(w,'employees') then raise exception 'Cancelled workspace allowed'; end if;
 result:=public.begin_checkout(buyer_id,'Paid','Custom',array['employees'],business_total,'business','month',1,false,null,'{"phone":"999"}');
 q:=(result->>'id')::uuid;
 perform public.sync_subscription(q,sub_id||'two',sub_id||'new',1,business_total,true);
 if not exists(select from public.business_settings s join public.businesses b on b.id=s.business_id where b.owner_id=buyer_id and s.phone='999') then
   raise exception 'Paid workspace creation failed';
 end if;
 raise notice 'Passed trial creation, term validation, one trial per owner, expiry, ownership checks, duplicate checkout, paid conversion, cancellation and paid workspace creation.';
end $$;
rollback;

