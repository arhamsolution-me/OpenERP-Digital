create function public.desktop_entitlement(workspace uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',id,'name',name,'industry',industry,'modules',modules,'status',status,
   'role',public.business_role(id),'storage_mode',storage_mode,'access_state',access_state,
   'trial_ends_at',trial_ends_at,'plan',plan,'user_id',auth.uid())
 from public.businesses where id=workspace and storage_mode='desktop' and status='active'
 and access_state='open' and (trial_ends_at is null or trial_ends_at>now())
 and public.business_role(id) in ('owner','manager','staff')
$$;
revoke all on function public.desktop_entitlement(uuid) from public,anon;
grant execute on function public.desktop_entitlement(uuid) to authenticated;
notify pgrst,'reload schema';
