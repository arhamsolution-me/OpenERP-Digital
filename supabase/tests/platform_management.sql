begin;
do $$
declare
 a uuid; o uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); w uuid; op text;
 params jsonb:=jsonb_build_object('reason','QA','name','Updated','industry','Retail','city','Lahore','member_id',m);
begin
 select user_id into strict a from erp_private.admins limit 1;
 insert into auth.users(id,email) values(o,o||'@example.test'),(m,m||'@example.test');
 w:=(public.begin_checkout(o,'Test','Custom',array['employees'],null,'business','month',1,true,null,'{}')->>'business_id')::uuid;
 insert into erp_private.members values(w,m,'staff');
 foreach op in array array['aal1','aal2'] loop
 perform set_config('request.jwt.claims',jsonb_build_object('sub',case when op='aal1' then a else o end,'aal',op)::text,true);
 begin perform public.admin_manage('block',w,params);raise sqlstate 'P0004' using message='Unauthorized action';exception when raise_exception then if sqlerrm<>'Verified administrator required' then raise;end if;end;
 end loop;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'aal','aal2')::text,true);
 perform public.admin_manage('profile',o,params);
 perform public.admin_manage('business',w,params);
 perform public.admin_manage('manager',w,params);
 if not exists(select 1 from erp_private.members where business_id=w and role='manager') then raise exception 'role failure';end if;
 perform public.admin_manage('remove',w,params);
 if exists(select 1 from erp_private.members where business_id=w) then raise exception 'remove failure';end if;
 perform public.admin_manage('block',w,params);
 update public.businesses set status='active' where id=w;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'aal','aal2')::text,true);
 if public.business_role(w)<>'blocked' or erp_private.can_access(w,'employees') then raise exception 'block failure';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'aal','aal2')::text,true);
 perform public.admin_manage('unblock',w,params);
 perform public.admin_manage('archive',w,params);
 perform public.admin_manage('unblock',w,params);
 if not exists(select 1 from public.businesses where id=w and name='Updated' and status='active') then raise exception 'restore failure';end if;
 perform public.admin_summary();perform public.admin_insights();
 raise notice 'Verified role checks, profile edits, access restrictions, membership changes and restoration';
end $$;
rollback;
