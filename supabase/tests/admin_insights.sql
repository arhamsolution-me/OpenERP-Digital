begin;
do $$
declare
  admin_id uuid;
  owner uuid:=gen_random_uuid();
  w uuid;
  q uuid;
  r uuid;
  result jsonb;
  amount integer;
  actor_id uuid;
  lvl text;
  d integer;
begin
  if has_function_privilege('anon','public.admin_insights()','execute') or
    has_function_privilege('anon','public.admin_extend_trial(uuid,integer,text)','execute') or
    has_function_privilege('anon','public.admin_mail_approvals()','execute') then
    raise exception 'Anonymous grants detected';
  end if;
  select user_id into strict admin_id from erp_private.admins limit 1;
  insert into auth.users(id,email) values(owner,owner||'@example.test');
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',owner,'aal','aal2')::text,true);
  result:=public.begin_checkout(owner,'Insights test','Custom',array['employees','email'],null,'business','month',1,true,null,'{"country":"Pakistan","city":"Lahore","team_size":"6"}');
  w:=(result->>'business_id')::uuid;
  -- Exercise historical cloud record accounting.
  update public.businesses set storage_mode='legacy' where id=w;
  select cycle_total into strict amount from public.businesses where id=w;
  insert into erp_private.mail_approvals(business_id) values(w);
  insert into erp_private.invites(business_id,email,role,expires_at) values
    (w,'fixture-private@example.test','staff',now()+interval '1 day'),
    (w,'expired@example.test','staff',now()-interval '1 day');
  insert into public.records(business_id,module,data) values(w,'employees','{"name":"private_dummy_value"}') returning id into r;
  delete from public.records where id=r;
  insert into public.records(business_id,module,data) values(w,'employees','{"name":"private_dummy_value"}');
  insert into erp_private.audit(business_id,action,resource,at) values(w,'INSERT',r::text,now()-interval '31 days');
  for actor_id,lvl in select * from (values(owner,'aal2'),(admin_id,'aal1')) roles loop
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor_id,'aal',lvl)::text,true);
    if actor_id=owner then
    if exists(select from public.admin_mail_approvals()) then raise exception 'Mail approval leak'; end if;
    begin perform public.admin_insights(); raise sqlstate 'P0004' using message='Unverified data access';
    exception when raise_exception then if sqlerrm not like 'Platform administrator%' then raise; end if; end;
    else perform public.admin_insights(); end if;
    begin perform public.admin_extend_trial(w,2,'Testing'); raise sqlstate 'P0004' using message='Unverified write access';
    exception when raise_exception then if sqlerrm not like 'Platform administrator%' then raise; end if; end;
  end loop;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',admin_id,'aal','aal2')::text,true);
  if not exists(select from public.admin_mail_approvals() m where m=w) then raise exception 'Missing approval'; end if;
  foreach d in array array[0,31,2] loop
    begin perform public.admin_extend_trial(w,d,case when d=2 then ' ' else 'Testing' end);
      raise sqlstate 'P0004' using message='Invalid extension allowed';
    exception when raise_exception then if sqlerrm not like 'Enter 1%' then raise; end if; end;
  end loop;
  if public.admin_extend_trial(w,30,'Testing') is distinct from now()+interval '888 hours' then
    raise exception 'Wrong end date';
  end if;
  begin perform public.admin_extend_trial(w,1,'Testing'); raise sqlstate 'P0004' using message='Over cap';
  exception when raise_exception then if sqlerrm not like 'A trial cannot%' then raise; end if; end;
  result:=public.admin_insights();
  if result::text like '%private_dummy_value%' or result::text like '%fixture-private@example.test%' or
    not exists(select from jsonb_array_elements(result->'usage') x where x->>'business_id'=w::text and x->>'user_id'=owner::text and x->>'module'='employees' and x->>'actions'='3') or
    not exists(select from jsonb_array_elements(result->'records') x where x->>'business_id'=w::text and x->>'count'='1') or
    not exists(select from jsonb_array_elements(result->'audit') x where x->>'business_id'=w::text and x->>'action'='trial.extend' and x->>'actor'=admin_id::text) or
    not exists(select from jsonb_array_elements(result->'locations') x where x->>'business_id'=w::text and x->>'city'='Lahore') or
    (select count(*) from jsonb_array_elements(result->'invites') x where x->>'business_id'=w::text)<>1 then
    raise exception 'Incorrect analytics';
  end if;
  update public.businesses set trial_started_at=now()-interval '8 days',trial_ends_at=now()-interval '1 day' where id=w;
  if public.admin_extend_trial(w,2,'Testing') is distinct from now()+interval '48 hours' then raise exception 'Expired trial extension failed'; end if;
  result:=public.begin_checkout(owner,'Insights test','Custom',array['employees','email'],amount,'business','month',1,false,w);
  q:=(result->>'id')::uuid;
  perform public.sync_subscription(q,'sub_'||owner,'evt_'||owner,1234,amount,true);
  if not exists(select from jsonb_array_elements(public.admin_insights()->'subscriptions') x where x->>'business_id'=w::text and x->>'subscription'='sub_'||owner and x->>'last_event'='1234') then
    raise exception 'Subscription missing';
  end if;
  begin perform public.admin_extend_trial(w,1,'Testing'); raise sqlstate 'P0004' using message='Paid workspace extended';
  exception when raise_exception then if sqlerrm not like 'Only unpaid%' then raise; end if; end;
  raise notice 'Verified analytics, access controls, audit and bounded trial extensions';
end $$;
rollback;

