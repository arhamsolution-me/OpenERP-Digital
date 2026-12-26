begin;
alter table erp_private.dining_orders drop constraint dining_orders_workspace_seat_fkey,
 add constraint dining_orders_workspace_seat_fkey foreign key(workspace,seat) references erp_private.dining_tables on delete cascade;
-- Permit password sessions for dashboard reads only. Preserve admin membership,
-- account suspension, enrolled MFA enforcement and existing write checks.
do $$
declare fn regprocedure; body text; changed text;
begin
 foreach fn in array array['public.admin_summary()'::regprocedure,'public.admin_insights()'::regprocedure,'public.admin_mail_approvals()'::regprocedure] loop
   body:=pg_get_functiondef(fn);
   changed:=replace(replace(body,' or (auth.jwt()->>''aal'') is distinct from ''aal2''',''),' and auth.jwt()->>''aal''=''aal2''','');
   if changed=body or position('public.is_platform_admin()' in changed)=0 or position('aal2' in changed)>0 then raise exception 'Unexpected admin function %',fn;end if;
   execute replace(changed,'Platform administrator access and authenticator verification required','Platform administrator access required');
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
