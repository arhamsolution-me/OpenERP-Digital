begin;
do $$
declare a uuid; outsider uuid; denied boolean:=false;
begin
 select user_id into a from erp_private.admins limit 1;
 select id into outsider from auth.users where id<>a and id not in(select user_id from erp_private.admins) limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'aal','aal1')::text,true);
 if jsonb_array_length(public.admin_summary()->'users')<1 then raise exception 'Empty admin data';end if;
 perform public.admin_insights();perform public.admin_mail_approvals();
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'aal','aal1')::text,true);
 begin perform public.admin_summary();exception when others then denied:=true;end;
 if not denied then raise exception 'Unexpected access';end if;
 raise notice 'Passed admin dashboard reads and nonadmin denial';
end $$;
rollback;
