begin;
create table erp_private.dining_photos(
 workspace uuid references erp_private.dining_sites on delete cascade,
 dish uuid, revision uuid not null, photo text not null check(length(photo)<=90000 and photo like 'data:image/webp;base64,%'),
 primary key(workspace,dish)
);
revoke all on erp_private.dining_photos from public,anon,authenticated;
create function public.dining_photos(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w uuid; entry jsonb; revisions jsonb;
begin
 if action='view' then
   select t.workspace into w from erp_private.dining_tables t join public.businesses b on b.id=t.workspace
    where t.token=(p->>'token')::uuid and t.enabled and b.industry='Restaurant' and b.status='active' and b.access_state='open'
      and (b.trial_ends_at is null or b.trial_ends_at>now()) and b.modules @> array['orders','menu','tables','kitchen','billing'];
   return coalesce((select jsonb_object_agg(f.dish,f.photo)
     from erp_private.dining_photos f join erp_private.dining_sites s on s.workspace=f.workspace
     where f.workspace=w and f.dish::text in (select jsonb_array_elements_text(p->'ids') limit 12)
     and s.items @> jsonb_build_array(jsonb_build_object('id',f.dish,'photo',f.revision))),'{}');
 end if;
 w:=(p->>'workspace')::uuid;
 if public.business_role(w) is distinct from 'owner' or not exists(select from public.businesses where id=w and status='active' and access_state='open' and industry='Restaurant' and (trial_ends_at is null or trial_ends_at>now())) then raise exception 'Restaurant owner required';end if;
 select jsonb_object_agg(v->>'id',v->>'photo') into revisions from erp_private.dining_sites s cross join lateral jsonb_array_elements(s.items) v where s.workspace=w and v->>'photo' is not null;
 if action='list' then
   delete from erp_private.dining_photos where workspace=w and revisions->>dish::text is distinct from revision::text;
   return coalesce((select jsonb_object_agg(dish,revision) from erp_private.dining_photos where workspace=w),'{}');
 elsif action='save' and octet_length(p::text)<1100000 then
   for entry in select value from jsonb_array_elements(p->'photos') loop
     if revisions->>(entry->>'id') is distinct from entry->>'revision' then raise exception 'Menu changed. Refresh before publishing.';end if;
     insert into erp_private.dining_photos values(w,(entry->>'id')::uuid,(entry->>'revision')::uuid,entry->>'photo')
      on conflict(workspace,dish) do update set revision=excluded.revision,photo=excluded.photo;
   end loop;
   return 'true';
 end if;
 raise exception 'Invalid photo request';
end $$;
revoke all on function public.dining_photos(text,jsonb) from public;
grant execute on function public.dining_photos(text,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
commit;
