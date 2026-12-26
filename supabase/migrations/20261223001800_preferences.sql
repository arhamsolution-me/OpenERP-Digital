-- Account preferences remain private under the existing own_profile policy.
alter table public.profiles
  add column department text check (length(department) <= 100),
  add column date_format text not null default 'en-GB' check (date_format in ('en-GB','en-US','en-CA')),
  add column clock_format text not null default '24h' check (clock_format in ('12h','24h')),
  add column inbox_order text not null default 'newest' check (inbox_order in ('newest','oldest')),
  add column reply_signature text not null default 'include' check (reply_signature in ('include','omit'));
grant update(department,date_format,clock_format,inbox_order,reply_signature) on public.profiles to authenticated;

-- These fields describe the workspace and are visible to its members.
alter table public.business_settings
  add column country text check (length(country) <= 100),
  add column city text check (length(city) <= 100),
  add column postal_code text check (length(postal_code) <= 24),
  add column legal_name text check (length(legal_name) <= 200),
  add column billing_email text check (length(billing_email) <= 254),
  add column team_size text check (length(team_size) <= 40);

create or replace function public.save_settings(workspace uuid, details jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  contact text;
begin
  if public.business_role(workspace) is distinct from 'owner' then
    raise exception 'Owner access required';
  end if;
  if nullif(trim(details->>'name'),'') is null then
    raise exception 'Enter a business name';
  end if;
  foreach contact in array array[details->>'email',details->>'billing_email'] loop
    if nullif(contact,'') is not null and contact !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+$' then
      raise exception 'Check the business email addresses';
    end if;
  end loop;
  if nullif(details->>'website','') is not null and details->>'website' !~ '^https?://[^[:space:]]+$' then
    raise exception 'Include http:// or https:// in the website address';
  end if;
  update public.businesses set name=trim(details->>'name') where id=workspace;
  insert into public.business_settings as s
    (business_id,phone,email,address,timezone,website,receipt_footer,country,city,postal_code,legal_name,billing_email,team_size)
  values
    (workspace,details->>'phone',details->>'email',details->>'address',details->>'timezone',
     details->>'website',details->>'receipt_footer',details->>'country',details->>'city',
     details->>'postal_code',details->>'legal_name',details->>'billing_email',details->>'team_size')
  on conflict(business_id) do update set
    phone=coalesce(excluded.phone,s.phone), email=coalesce(excluded.email,s.email),
    address=coalesce(excluded.address,s.address), timezone=coalesce(excluded.timezone,s.timezone),
    website=coalesce(excluded.website,s.website), receipt_footer=coalesce(excluded.receipt_footer,s.receipt_footer),
    country=coalesce(excluded.country,s.country), city=coalesce(excluded.city,s.city),
    postal_code=coalesce(excluded.postal_code,s.postal_code), legal_name=coalesce(excluded.legal_name,s.legal_name),
    billing_email=coalesce(excluded.billing_email,s.billing_email), team_size=coalesce(excluded.team_size,s.team_size);
  insert into erp_private.audit(action,business_id) values ('settings.update',workspace);
end $$;
-- Creation also runs during service-role checkout without auth.uid().
create or replace function erp_private.initial_settings(workspace uuid, details jsonb)
returns void language sql set search_path='' as $$
  insert into public.business_settings
    (business_id, phone, email, address, timezone, website, receipt_footer, country, city, team_size,
     postal_code, legal_name, billing_email)
  values
    (workspace, details->>'phone', details->>'email', details->>'address',
     details->>'timezone', details->>'website', details->>'receipt_footer',
     details->>'country', details->>'city', details->>'team_size',
     details->>'postal_code', details->>'legal_name', details->>'billing_email')
  on conflict (business_id) do nothing
$$;
revoke all on function erp_private.initial_settings(uuid,jsonb) from public, anon, authenticated;
notify pgrst,'reload schema';
