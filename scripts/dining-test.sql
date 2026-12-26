begin;
do $$
declare
 w uuid:=gen_random_uuid(); u uuid; owner_claim text; t uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); data jsonb; result jsonb; order_id uuid; s text; chef_id uuid; chef_email text;
begin
 select id into u from auth.users where email_confirmed_at is not null limit 1;
 owner_claim:=jsonb_build_object('sub',u)::text;
 perform set_config('request.jwt.claims',owner_claim,true);
 insert into public.businesses(id,owner_id,name,industry,modules,monthly,status) values(w,u,'Test Cafe','Restaurant',array['menu','tables','kitchen','billing','orders','inventory'],1000,'active');
 data:=jsonb_build_object('workspace',w,'company','test-'||w,'tables',jsonb_build_array(jsonb_build_object('id',t,'name','T1')),'items',jsonb_build_array(jsonb_build_object('id',i,'name','Tea','price',50,'available',true,'capacity',3)));
 perform public.dining('publish',data);
 result:=public.dining('board',data);
 data:=data||jsonb_build_object('token',result#>>'{tables,0,token}','request',r,'name','Guest','items',jsonb_build_array(jsonb_build_object('id',i,'qty',2,'price',1)),'payment','cash');
 select id,email into chef_id,chef_email from auth.users where email_confirmed_at is not null and id<>u limit 1;
 if public.chef_address_available(chef_email) then raise exception 'Existing email accepted';end if;
 chef_id:=gen_random_uuid();chef_email:=chef_id::text||'@example.test';
 insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values(chef_id,chef_email,now(),jsonb_build_object('chef_workspace',w,'chef_owner',u));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',chef_id)::text,true);
 if not public.chef_password_required() or public.dining('assignments','{}')<>'[]'::jsonb then raise exception 'Unlocked too early';end if;
 begin
   perform public.dining('board',data);
   raise exception 'Kitchen unlocked early';
 exception when others then if sqlerrm<>'Restaurant access required' then raise;end if;end;
 update auth.users set encrypted_password='test-only-change' where id=chef_id;
 if public.chef_password_required() then raise exception 'Password change failed';end if;
 perform set_config('request.jwt.claims','{}',true);
 if public.dining('menu',data)#>>'{items,0,name}' is distinct from 'Tea' then raise exception 'Menu failed'; end if;
 perform public.dining('book',data);
 if public.dining('menu',data-'request')->>'busy' is distinct from 'true' then raise exception 'Double booking';end if;
 result:=public.dining('place',data);
 order_id:=(result->>'id')::uuid;
 if result->>'total' is distinct from '100' or public.dining('place',data)<>result then raise exception 'Price/retry failed';end if;
 data:=data||jsonb_build_object('id',order_id);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',chef_id)::text,true);
 if jsonb_array_length(public.dining('assignments','{}'))=0 then raise exception 'Chef assignment failed';end if;
 result:=public.dining('board',data);
 if result#>>'{orders,0,total}' is not null then raise exception 'Kitchen payment visibility';end if;
 foreach s in array array['Preparing','Ready','Served','Completed'] loop
   if s='Served' then perform set_config('request.jwt.claims',owner_claim,true);end if;
   perform public.dining('status',data||jsonb_build_object('status',s));
 end loop;
 if public.dining('track',data)->>'paid' is distinct from 'true' then raise exception 'Payment failed';end if;
 perform public.dining('sync',data);
 raise notice 'Passed restaurant lifecycle';
end $$;
rollback;
