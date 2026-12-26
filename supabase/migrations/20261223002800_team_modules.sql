alter table erp_private.members add column allowed_modules text[];
alter table erp_private.invites add column allowed_modules text[];

create function public.team_modules(workspace uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('modules',coalesce(m.allowed_modules,i.allowed_modules,b.modules))),'[]')
 from public.team(workspace) t join public.businesses b on b.id=workspace
 left join auth.users u on lower(u.email)=lower(t.email)
 left join erp_private.members m on m.business_id=workspace and m.user_id=u.id and t.status='joined'
 left join erp_private.invites i on i.business_id=workspace and i.email=t.email and t.status='pending'
 where b.owner_id=auth.uid() and b.plan='business' and b.storage_mode='desktop'
$$;

create function public.assign_modules(workspace uuid,member_email text,member_role text,selected text[]) returns void
language plpgsql security definer set search_path='' as $$
declare b public.businesses; address text:=lower(trim(member_email)); target uuid;
begin
 select * into b from public.businesses where id=workspace and owner_id=auth.uid() and storage_mode='desktop' and plan='business' and access_state='open' for update;
 if not found then raise exception 'Business owner required'; end if;
 if member_role<>'remove' then
  if b.trial_ends_at<=now() or coalesce(cardinality(selected),0)=0 or not selected <@ b.modules
    or selected && array['ai','email','retail'] or (member_role='staff' and selected && array['employees','attendance','payroll','expenses','accounting','automation'])
    then raise exception 'Choose permitted workspace modules';end if;
  if exists(select from public.modules where id=any(selected) and not requires <@ selected) then raise exception 'Include all required modules';end if;
  if exists(select from erp_private.dining_chefs c where c.workspace=b.id and email=address) then raise exception 'Remove chef access first';end if;
 end if;
 perform public.set_member(workspace,address,member_role);
 if member_role='remove' then return;end if;
 select id into target from auth.users where lower(email)=address and email_confirmed_at is not null;
 update erp_private.members set allowed_modules=selected where business_id=b.id and user_id=target;
 if not found then
   update erp_private.invites set allowed_modules=selected where business_id=b.id and email=address;
   if not found then raise exception 'Unable to assign modules';end if;
 end if;
 insert into erp_private.audit(business_id,action,resource) values(b.id,'team.modules',array_to_string(selected,','));
end $$;
revoke all on function public.team_modules(uuid),public.assign_modules(uuid,text,text,text[]) from public,anon;
grant execute on function public.team_modules(uuid),public.assign_modules(uuid,text,text,text[]) to authenticated;
create or replace function public.claim_invitations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  address text;
  claimed integer;
begin
  select lower(email) into address from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if address is null then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended(address,0));
  with accepted as (
    delete from erp_private.invites i where i.email=address and i.expires_at>now()
      and exists(select from public.businesses b where b.id=i.business_id and b.status='active'
        and (b.trial_ends_at is null or b.trial_ends_at>now()))
    returning *
  ), joined as (
    insert into erp_private.members(business_id,user_id,role,allowed_modules)
      select business_id,auth.uid(),role,allowed_modules from accepted
      on conflict do nothing returning business_id
  )
  insert into erp_private.audit(business_id,action) select business_id,'team.join' from joined;
  get diagnostics claimed = row_count;
  return claimed; end $$;
create or replace function public.desktop_entitlement(workspace uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',b.id,'name',name,'industry',industry,'modules',array(select x from unnest(b.modules) x where b.owner_id=auth.uid() or x=any(coalesce(m.allowed_modules,b.modules))),'status',status,
   'role',public.business_role(b.id),'storage_mode',storage_mode,'access_state',access_state,
   'trial_ends_at',trial_ends_at,'plan',plan,'user_id',auth.uid())
 from public.businesses b left join erp_private.members m on m.business_id=b.id and m.user_id=auth.uid() where b.id=workspace and storage_mode='desktop' and status='active'
 and access_state='open' and (trial_ends_at is null or trial_ends_at>now())
 and (b.owner_id=auth.uid() or b.plan='business') and public.business_role(b.id) in ('owner','manager','staff')
$$;

do $guard$
declare f text:=pg_get_functiondef('public.dining(text,jsonb)'::regprocedure);
begin
 if strpos(f,'actor:=public.business_role(w);')=0 then raise exception 'Unknown dining version';end if;
 execute replace(f,'actor:=public.business_role(w);',$patch$actor:=public.business_role(w);
   if actor='manager' and not coalesce((public.desktop_entitlement(w)->'modules') @> '["menu","orders","tables","kitchen","billing"]'::jsonb,false)
    then raise exception 'Restaurant management permissions required'; end if;$patch$);
end $guard$;
notify pgrst,'reload schema';
