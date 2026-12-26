-- Only service-created, identity-bound chef assignments can be added.
alter table erp_private.dining_chefs add column chef_id uuid references auth.users(id) on delete cascade,
 add column change_required boolean not null default false;
update erp_private.dining_chefs c set chef_id=u.id from auth.users u where lower(u.email)=c.email and u.email_confirmed_at is not null;

create or replace function erp_private.new_chef_only() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.email,0));
 if new.chef_id is null or not new.change_required then raise exception 'Assign the chef using the latest desktop app.';end if;
 if exists(select from auth.users where lower(email)=new.email and id<>new.chef_id)
 or exists(select from erp_private.dining_chefs where email=new.email)
 or exists(select from erp_private.invites where email=new.email and expires_at>now())
 then raise exception 'Email already assigned';end if;
 return new;
end $$;

create function erp_private.register_chef() returns trigger language plpgsql security definer set search_path='' as $$
declare w uuid:=(new.raw_app_meta_data->>'chef_workspace')::uuid;
 actor_id uuid:=(new.raw_app_meta_data->>'chef_owner')::uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(actor_id::text,22));
 if not exists(select from public.businesses b join erp_private.dining_sites s on s.workspace=b.id
   where b.id=w and b.owner_id=actor_id and b.industry='Restaurant' and b.plan='business' and b.status='active'
   and b.access_state='open' and b.storage_mode='desktop' and (b.trial_ends_at is null or b.trial_ends_at>now())
   and b.modules @> array['menu','orders','tables','kitchen','billing'])
 or (select count(*) from erp_private.audit where actor=actor_id and action='chef.invite' and at>now()-interval '1 hour')>=10
 then raise exception 'Chef invitation unavailable';end if;
 insert into erp_private.dining_chefs(workspace,email,chef_id,change_required) values(w,lower(new.email),new.id,true);
 insert into erp_private.audit(actor,business_id,action,resource) values(actor_id,w,'chef.invite',new.id::text);
 return new;
end $$;
create trigger create_kitchen_invite after insert on auth.users for each row
 when (new.raw_app_meta_data->>'chef_workspace' is not null) execute function erp_private.register_chef();

create function erp_private.complete_chef_password() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update erp_private.dining_chefs set change_required=false where chef_id=new.id and change_required;
 return new;
end $$;
create trigger finish_chef_password after update of encrypted_password on auth.users for each row
 when (old.encrypted_password is distinct from new.encrypted_password and coalesce(new.encrypted_password,'')<>'' and new.raw_app_meta_data->>'chef_workspace' is not null)
 execute function erp_private.complete_chef_password();
create function public.chef_password_required() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from erp_private.dining_chefs where chef_id=auth.uid() and change_required)
$$;
revoke all on function erp_private.complete_chef_password(),erp_private.register_chef(),public.chef_password_required() from public,anon,authenticated;
grant execute on function public.chef_password_required() to authenticated;
do $$
declare f text:=pg_get_functiondef('public.dining(text,jsonb)'::regprocedure);
begin
 if strpos(f,'where c.email=mail')=0 or strpos(f,'where workspace=w and email=mail')=0 then raise exception 'Unknown kitchen version';end if;
 f:=replace(f,'where c.email=mail','where c.email=mail and (c.chef_id is null or c.chef_id=auth.uid()) and not c.change_required');
 f:=replace(f,'where workspace=w and email=mail','where workspace=w and email=mail and (chef_id is null or chef_id=auth.uid()) and not change_required');
 execute f;
end $$;
notify pgrst,'reload schema';
create function public.chef_address_available(address text) returns boolean language sql security definer set search_path='' as $$
 select not exists(select from auth.users where lower(email)=address)
 and not exists(select from erp_private.dining_chefs where email=address)
 and not exists(select from erp_private.invites where email=address and expires_at>now())
$$;
revoke all on function public.chef_address_available(text) from public,anon,authenticated;
grant execute on function public.chef_address_available(text) to service_role;
