do $$
declare w uuid:=gen_random_uuid();u uuid; v uuid; e text; denied boolean:=false;
begin
 select id into u from auth.users where email_confirmed_at is not null limit 1;
 select id,email into v,e from auth.users where email_confirmed_at is not null and id<>u limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u)::text,true);
 insert into public.businesses(id,owner_id,name,industry,modules,monthly,status,plan,storage_mode) values(w,u,'Test Access','Restaurant',array['menu','tables','kitchen','billing','orders','inventory'],1000,'active','business','desktop');
 perform public.assign_modules(w,e,'manager',array['inventory']);
 if jsonb_array_length(public.team_modules(w))<>2 then raise exception 'Missing invite';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v)::text,true);
 perform public.claim_invitations();
 if public.desktop_entitlement(w)->'modules' is distinct from '["inventory"]'::jsonb then raise exception 'Wrong modules';end if;
 begin perform public.dining('board',jsonb_build_object('workspace',w));exception when others then denied:=sqlerrm='Restaurant management permissions required';end;
 if not denied then raise exception 'Manager access';end if;
 denied:=false;
 begin perform public.assign_modules(w,e,'manager',array['menu']);exception when others then denied:=sqlerrm='Business owner required';end;
 if not denied then raise exception 'Manager edited permissions';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u)::text,true);
 perform public.assign_modules(w,e,'staff',array['menu','orders']);
 perform public.assign_modules(w,e,'remove','{}');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v)::text,true);
 if public.desktop_entitlement(w) is not null then raise exception 'Still permitted';end if;
end $$;
