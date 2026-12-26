-- Operational data stays in RLS-protected tables. Memberships, billing and
-- administrative grants are only accessed through scoped database functions.
create schema if not exists erp_private;
revoke all on schema erp_private from public, anon, authenticated;

create table public.modules (
  id text primary key,
  name text not null,
  price integer not null check (price between 1 and 999999),
  requires text[] not null default '{}'
);
insert into public.modules (id, name, price, requires) values
  ('menu', 'Menu', 500, '{}'),
  ('orders', 'Orders', 800, '{menu}'),
  ('tables', 'Tables', 300, '{orders}'),
  ('kitchen', 'Kitchen', 500, '{orders}'),
  ('inventory', 'Inventory', 1000, '{}'),
  ('recipes', 'Recipes', 400, '{inventory,orders}'),
  ('billing', 'Billing', 500, '{}'),
  ('purchasing', 'Purchasing', 500, '{inventory}'),
  ('employees', 'Employees', 600, '{}'),
  ('attendance', 'Attendance', 300, '{employees}'),
  ('payroll', 'Payroll', 800, '{employees}'),
  ('students', 'Students', 600, '{}'),
  ('fees', 'Fees', 400, '{students,billing}'),
  ('crm', 'CRM', 500, '{}'),
  ('marketing', 'Marketing', 500, '{crm}'),
  ('projects', 'Projects', 600, '{}'),
  ('appointments', 'Appointments', 400, '{}'),
  ('expenses', 'Expenses', 400, '{}'),
  ('ai', 'AI assistant', 1000, '{}'),
  ('automation', 'Automation', 500, '{}');

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  name text not null check (length(name) between 1 and 100),
  industry text not null check (length(industry) between 1 and 80),
  modules text[] not null,
  monthly integer not null check (monthly > 0),
  status text not null check (status in ('active','inactive')),
  created_at timestamptz not null default now()
);
create index on public.businesses(owner_id);

create table erp_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table erp_private.members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('manager','staff')),
  primary key (business_id,user_id)
);
create index on erp_private.members(user_id);
create table erp_private.invites (
  business_id uuid not null references public.businesses(id) on delete cascade,
  email text not null,
  role text not null check (role in ('manager','staff')),
  expires_at timestamptz not null default now() + interval '7 days',
  primary key (business_id,email)
);
create index on erp_private.invites(email);

create table public.records (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id),
  module text not null references public.modules(id),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.records(business_id,module,created_at desc);

create table erp_private.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  business_id uuid,
  action text not null,
  resource text
);
create index on erp_private.audit(business_id,at desc);

create function erp_private.stamp_record() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (old.id,old.business_id,old.module,old.created_at)
     is distinct from (new.id,new.business_id,new.module,new.created_at) then
    raise exception 'Record identity is immutable';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger stamp_record before update on public.records
for each row execute function erp_private.stamp_record();

create function erp_private.audit_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into erp_private.audit(business_id,action,resource)
  values (coalesce(new.business_id, old.business_id),tg_op,coalesce(new.id,old.id)::text);
  return null;
end $$;
create trigger record_history after insert or update or delete on public.records
for each row execute function erp_private.audit_record();

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from erp_private.admins where user_id = auth.uid())
$$;

create function public.business_role(workspace uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when b.owner_id = auth.uid() then 'owner' else m.role end
  from public.businesses b left join erp_private.members m
    on m.business_id = b.id and m.user_id = auth.uid()
  where b.id = workspace
$$;

create function erp_private.can_access(workspace uuid, feature text, deleting boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.businesses b where b.id = workspace and b.status = 'active'
      and feature = any(b.modules) and case public.business_role(workspace)
        when 'owner' then true
        when 'manager' then true
        when 'staff' then not deleting and feature not in ('employees','attendance','expenses','payroll','ai','automation')
        else false
      end
  )
$$;

alter table public.modules enable row level security;
alter table public.businesses enable row level security;
alter table public.records enable row level security;
revoke all on public.modules, public.businesses, public.records from public, anon, authenticated;
grant select on public.modules to anon, authenticated;
grant select on public.businesses to authenticated;
grant select, delete, insert (id,business_id,module,data), update (data)
  on public.records to authenticated;
create policy catalog on public.modules for select to anon, authenticated using (true);
create policy own_businesses on public.businesses for select to authenticated
  using (public.business_role(id) is not null);
create policy read_records on public.records for select to authenticated
  using (erp_private.can_access(business_id,module));
create policy create_records on public.records for insert to authenticated
  with check (erp_private.can_access(business_id,module));
create policy change_records on public.records for update to authenticated
  using (erp_private.can_access(business_id,module))
  with check (erp_private.can_access(business_id,module));
create policy delete_records on public.records for delete to authenticated
  using (erp_private.can_access(business_id,module,true));

create function public.team(workspace uuid)
returns table(email text,role text,status text)
language sql stable security definer set search_path = '' as $$
  select u.email::text, 'owner', 'joined'
    from public.businesses b join auth.users u on u.id = b.owner_id
    where b.id = workspace and public.business_role(workspace) = 'owner'
  union all
  select u.email::text, m.role, 'joined'
    from erp_private.members m join auth.users u on m.user_id = u.id
    where m.business_id = workspace and public.business_role(workspace) = 'owner'
  union all
  select i.email, i.role, 'pending' from erp_private.invites i
    where i.business_id = workspace and i.expires_at > now() and public.business_role(workspace) = 'owner'
$$;

create function public.set_member(workspace uuid, member_email text, member_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(trim(member_email));
  target uuid;
begin
  if not exists (select from public.businesses where id = workspace and owner_id = auth.uid()
    and (status = 'active' or member_role = 'remove')) then
    raise exception 'Owner access required';
  end if;
  if address is null or length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or member_role is null or member_role not in ('manager','staff','remove') then
    raise exception 'Invalid email or role';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(address,0));
  select id into target from auth.users where lower(email) = address and email_confirmed_at is not null;
  if target = auth.uid() then raise exception 'Owner role cannot be changed'; end if;
  delete from erp_private.invites where business_id = workspace and email = address;
  if member_role = 'remove' then
    delete from erp_private.members where business_id = workspace and user_id = target;
  else
    update erp_private.members set role = member_role where business_id = workspace and user_id = target;
    if not found then
      insert into erp_private.invites(business_id,email,role) values (workspace,address,member_role);
    end if;
  end if;
  insert into erp_private.audit(business_id,action,resource) values (workspace,'team.' || member_role,target::text);
end $$;

create function public.claim_invitations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  address text;
  claimed integer;
begin
  select lower(email) into address from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if address is null then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended(address,0));
  with accepted as (
    delete from erp_private.invites where email = address and expires_at > now() returning *
  ), joined as (
    insert into erp_private.members(business_id,user_id,role)
      select business_id,auth.uid(),role from accepted
      on conflict do nothing returning business_id
  )
  insert into erp_private.audit(business_id,action) select business_id,'team.join' from joined;
  get diagnostics claimed = row_count;
  return claimed;
end $$;

create function public.admin_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Platform access required'; end if;
  return jsonb_build_object(
    'businesses',coalesce((select jsonb_agg(b order by created_at desc) from public.businesses b),'[]'),
    'users',coalesce((select jsonb_agg(u) from (select id,email,created_at from auth.users) u),'[]'),
    'members',coalesce((select jsonb_agg(m) from (
      select id as business_id,owner_id as user_id,'owner' as role from public.businesses
      union all select business_id,user_id,role from erp_private.members
    ) m),'[]')
  );
end $$;

create function public.admin_set_price(module_id text,new_price integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Platform access required'; end if;
  update public.modules set price = new_price where id = module_id;
  if not found then raise exception 'Unknown module'; end if;
  insert into erp_private.audit(action,resource) values ('price.change',module_id || '=' || new_price::text);
end $$;

revoke execute on function public.team(uuid),public.set_member(uuid,text,text),public.claim_invitations(),
 public.is_platform_admin(),public.business_role(uuid),public.admin_summary(),public.admin_set_price(text,integer)
 from public, anon;
grant execute on function public.team(uuid),public.set_member(uuid,text,text),public.claim_invitations(),
 public.is_platform_admin(),public.business_role(uuid),public.admin_summary(),public.admin_set_price(text,integer)
 to authenticated;
