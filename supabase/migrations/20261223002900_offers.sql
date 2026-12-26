-- Existing subscriptions and accepted quotes retain their original amounts.
create function erp_private.offer_rate(months integer) returns numeric language sql immutable set search_path='' as $$
 select case when months>=36 then .55 when months>=24 then .60 when months>=12 then .65 when months>=6 then .70 when months>=3 then .75 else .80 end
$$;
revoke all on function erp_private.offer_rate(integer) from public,anon,authenticated;
do $$
declare fn regprocedure; body text; revised text;
begin
 foreach fn in array array['public.begin_checkout(uuid,text,text,text[],integer,text,text,integer,boolean,uuid,jsonb)'::regprocedure,'erp_private.reprice(uuid,text[],text,text,integer,integer)'::regprocedure] loop
 body:=pg_get_functiondef(fn);
 revised:=replace(body,'sum(round(price::numeric','sum(round(price::numeric*erp_private.offer_rate(periods*case when cycle=''year'' then 12 else 1 end)');
 if body=revised then raise exception 'Pricing function changed';end if;
 execute revised;
 end loop;
end $$;

create function erp_private.new_chef_only() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.email,0));
 if exists(select from auth.users where lower(email)=new.email)
 or exists(select from erp_private.dining_chefs where email=new.email)
 or exists(select from erp_private.invites where email=new.email and expires_at>now())
 then raise exception 'Use a new email address that has not been registered or assigned.';end if;
 return new;
end $$;
revoke all on function erp_private.new_chef_only() from public,anon,authenticated;
create trigger new_chef_only before insert on erp_private.dining_chefs for each row execute function erp_private.new_chef_only();
notify pgrst,'reload schema';
