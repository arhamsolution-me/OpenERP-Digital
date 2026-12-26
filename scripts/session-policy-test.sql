-- For the disposable local PostgreSQL fixture only. The identities below are synthetic.
begin;
do $$
declare a uuid; s uuid:=gen_random_uuid();
begin
 select id into strict a from auth.users where email='qa1@example.test';
 insert into auth.sessions(id,user_id,not_after) values(s,a,now()+interval '10 minutes');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',s,'role','authenticated','aal','aal1')::text,true);
 perform erp_private.assert_session();
 insert into auth.mfa_factors(user_id,status,factor_type) values(a,'verified','totp');
 begin perform erp_private.assert_session();raise exception 'Second factor required';exception when sqlstate 'PT403' then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',s,'role','authenticated','aal','aal2')::text,true);
 perform erp_private.assert_session();
 update auth.sessions set not_after=now()-interval '1 minute' where id=s;
 begin perform erp_private.assert_session();raise exception 'Expected expired session';exception when sqlstate 'PT401' then null;end;
 update auth.sessions set not_after=now()+interval '10 minutes' where id=s;
end $$;

set local role authenticated;
do $$
declare n int;
begin
 perform erp_private.assert_session();
 if (select count(*) from public.profiles)<>1 or not exists (select from public.profiles where user_id=auth.uid()) then raise exception 'Profile scope mismatch';end if;
 update public.profiles set full_name='QA local' where user_id=auth.uid();
 get diagnostics n=row_count;
 if n<>1 then raise exception 'Profile update count mismatch';end if;
 update public.profiles set full_name='Other' where user_id<>auth.uid();
 get diagnostics n=row_count;
 if n<>0 then raise exception 'Profile isolation mismatch';end if;
end $$;
reset role;
do $$begin
 if has_table_privilege('anon','public.profiles','select') or has_table_privilege('anon','public.profiles','update') then raise exception 'Profile grants differ from policy';end if;
 if exists(select from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname='public' and c.relname in ('businesses','profiles','business_settings','mail','records','modules') and not c.relrowsecurity) then raise exception 'Expected RLS';end if;
end$$;
rollback;
