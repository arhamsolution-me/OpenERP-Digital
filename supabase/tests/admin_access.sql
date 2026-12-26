begin;
do $$
declare actor uuid; target_id uuid :=gen_random_uuid(); session_key uuid:=gen_random_uuid(); response jsonb; blocked boolean:=false;
begin
 select user_id into strict actor from erp_private.admins limit 1;
 insert into auth.users(id,email) values(target_id,target_id::text||'@example.test');
 insert into auth.sessions(id,user_id,created_at) values(session_key,target_id,now()-interval '5 minutes');
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor,'aal','aal1')::text,true);
 begin
 perform public.admin_user_access(target_id,'suspend');
 exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'Admin write requires MFA';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor,'aal','aal2')::text,true);
 response:=public.admin_summary();
 if not exists(select from jsonb_array_elements(response->'users') u where u->>'id'=target_id::text) then raise exception 'missing fixture';end if;
 perform public.admin_user_access(target_id,'suspend');
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',target_id,'aal','aal2','session_id',session_key)::text,true);
 begin perform erp_private.assert_session(); raise exception 'suspended allowed'; exception when sqlstate 'PT403' then null;end;
 blocked:=false;
 begin perform public.admin_user_access(actor,'suspend');exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'regular user allowed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor,'aal','aal2')::text,true);
 perform public.admin_user_access(target_id,'restore');
 perform public.admin_user_access(target_id,'revoke');
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',target_id,'aal','aal2','session_id',session_key)::text,true);
 begin perform erp_private.assert_session();raise exception 'revoked session allowed';exception when sqlstate 'PT401' then null;end;
 response:=public.begin_checkout(target_id,'Sample','Custom',array['employees'],432,'personal','month',1,false,null,'{}'::jsonb);
 if (response->>'due')::int<>432 then raise exception 'discount incorrect';end if;
 raise notice 'Verified admin MFA, account suspension, restore, role denial, session revocation and Personal pricing';
end $$;
rollback;

