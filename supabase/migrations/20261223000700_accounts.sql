insert into public.modules(id,name,price,category,description) values
('email','Email',300,'Clients','Write drafts, send team messages and track outgoing mail.'),
('accounting','Accounting',1200,'Finance','Post journals, reconcile accounts and review financial statements.');

create table public.profiles(
 user_id uuid primary key default auth.uid() references auth.users on delete cascade,
 full_name text not null check(length(trim(full_name)) between 1 and 100),
 job_title text check(length(job_title)<=100),phone text check(length(phone)<=40),
 timezone text default 'UTC' check(length(timezone)<=80),signature text check(length(signature)<=500)
);
create function erp_private.new_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(user_id,full_name) values(new.id,left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),nullif(split_part(new.email,'@',1),''),'Member'),100)) on conflict do nothing;
 return new;
end $$;
create trigger create_profile after insert on auth.users for each row execute function erp_private.new_profile();
insert into public.profiles(user_id,full_name) select id,left(coalesce(nullif(split_part(email,'@',1),''),'Member'),100) from auth.users on conflict do nothing;
alter table public.profiles enable row level security;
revoke all on public.profiles from public,anon,authenticated;
grant select,update(full_name,job_title,phone,timezone,signature) on public.profiles to authenticated;
create policy own_profile on public.profiles for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create table public.business_settings(
 business_id uuid primary key references public.businesses on delete cascade,
 phone text check(length(phone)<=40), email text check(length(email)<=254),
 address text check(length(address)<=500),timezone text check(length(timezone)<=80),
 website text check(length(website)<=500),receipt_footer text check(length(receipt_footer)<=500)
);
alter table public.business_settings enable row level security;
revoke all on public.business_settings from public,anon,authenticated;
grant select on public.business_settings to authenticated;
create policy team_settings on public.business_settings for select to authenticated using(public.business_role(business_id) is not null);
create function public.save_settings(workspace uuid, details jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if public.business_role(workspace) is distinct from 'owner' then raise exception 'Owner access required'; end if;
 update public.businesses set name=trim(details->>'name') where id=workspace;
 insert into public.business_settings values(workspace,details->>'phone',details->>'email',details->>'address',details->>'timezone',details->>'website',details->>'receipt_footer')
 on conflict(business_id) do update set phone=excluded.phone,email=excluded.email,address=excluded.address,timezone=excluded.timezone,website=excluded.website,receipt_footer=excluded.receipt_footer;
 insert into erp_private.audit(action,business_id) values('settings.update',workspace);
end $$;

create table public.mail(
 id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses on delete cascade,
 author uuid default auth.uid() references auth.users on delete set null,recipient_id uuid references auth.users on delete set null,
 sender text not null,recipient text not null check(length(recipient)<=254),
 subject text not null check(length(subject)<=160),body text not null check(length(body)<=10000),
 status text not null check(status in ('internal','queued','sent','failed','draft','delivered','sending')),
 created_at timestamptz default now() not null
);
create index on public.mail(business_id,author,created_at desc);
create index on public.mail(business_id,recipient_id,created_at desc);
alter table public.mail enable row level security;
revoke all on public.mail from public,anon,authenticated;
grant select,delete on public.mail to authenticated;
grant select,update on public.mail to service_role;
create policy mailbox on public.mail for select to authenticated using(
 (author=(select auth.uid()) or (recipient_id=(select auth.uid()) and status='internal')) and erp_private.can_access(business_id,'email'));
create policy delete_draft on public.mail for delete to authenticated using(author=(select auth.uid()) and status='draft' and erp_private.can_access(business_id,'email'));
create function public.save_mail(workspace uuid, details jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare dest text:=lower(trim(coalesce(details->>'recipient',''))); from_address text; target uuid; mid uuid:=nullif(details->>'id','')::uuid; state text:='draft';
begin
 if not erp_private.can_access(workspace,'email') then raise exception 'Email access required'; end if;
 select email into from_address from auth.users where id=auth.uid();
 if details->>'send'='true' then
 if dest !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+[.][^[:space:]@,;]+$' or coalesce(trim(details->>'subject'),'')='' or coalesce(trim(details->>'body'),'')='' or (details->>'subject') ~ '[[:cntrl:]]' then raise exception 'Check the recipient, subject and message'; end if;
 select u.id into target from auth.users u join public.businesses b on b.id=workspace where lower(u.email)=dest and (u.id=b.owner_id or exists(select from erp_private.members m where m.user_id=u.id and m.business_id=workspace));
 state:=case when target is null then 'queued' else 'internal' end;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,7));
 if (select count(*) from public.mail where author=auth.uid() and status<>'draft' and created_at>now()-interval '1 hour')>=60 then raise exception 'Hourly send limit reached';end if;
 end if;
 if mid is null then
 insert into public.mail(business_id,recipient_id,sender,recipient,subject,body,status) values(workspace,target,from_address,dest,details->>'subject',details->>'body',state) returning id into mid;
 else
 update public.mail set recipient_id=target,recipient=dest,subject=details->>'subject',body=details->>'body',status=state,created_at=now() where id=mid and business_id=workspace and author=auth.uid() and status='draft';
 if not found then raise exception 'Draft unavailable';end if;
 end if;
 return jsonb_build_object('id',mid,'status',state);
end $$;
revoke all on function public.save_mail(uuid,jsonb), public.save_settings(uuid,jsonb) from public,anon;
grant execute on function public.save_mail(uuid,jsonb),public.save_settings(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
