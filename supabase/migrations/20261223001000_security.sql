-- Apply to this project's REST entry point. Checks both session revocation and MFA.
create function erp_private.assert_session() returns void language plpgsql stable security definer set search_path='' as $$
declare claims jsonb := auth.jwt();
begin
 if claims->>'role' is distinct from 'authenticated' then return; end if;
 if not exists(select 1 from auth.sessions where user_id=auth.uid() and id=(claims->>'session_id')::uuid and (not_after is null or not_after>now()))
 then raise sqlstate 'PT401' using message='Session expired. Sign in again.'; end if;
 if claims->>'aal' is distinct from 'aal2' and exists(select from auth.mfa_factors where user_id=auth.uid() and status='verified')
 then raise sqlstate 'PT403' using message='Verify your second factor to continue.'; end if;
end $$;
revoke all on function erp_private.assert_session() from public;
grant usage on schema erp_private to anon,authenticated,service_role;
grant execute on function erp_private.assert_session() to anon,authenticated,service_role;
alter role authenticator set pgrst.db_pre_request='erp_private.assert_session';
-- Expose no private relations or internal helpers to clients.
revoke all on all tables in schema erp_private from anon,authenticated,public;
revoke execute on all functions in schema erp_private from public,anon,authenticated;
grant execute on function erp_private.assert_session() to anon,authenticated,service_role;
grant execute on function erp_private.can_access(uuid,text,boolean) to authenticated;
notify pgrst,'reload config';
notify pgrst,'reload schema';
