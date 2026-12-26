begin;
create table erp_private.dining_sites(
 workspace uuid primary key references public.businesses on delete cascade,
 slug text unique not null check(slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
 online text not null default '', items jsonb not null, updated timestamptz default now()
);
create table erp_private.dining_tables(
 workspace uuid references erp_private.dining_sites on delete cascade,
 id uuid, name text not null, token uuid unique default gen_random_uuid(),
 enabled boolean default true, occupied boolean default false,
 hold uuid, guest text, until_at timestamptz, primary key(workspace,id)
);
create table erp_private.dining_chefs(
 workspace uuid references erp_private.dining_sites on delete cascade,
 email text, primary key(email,workspace)
);
create table erp_private.dining_orders(
 id uuid primary key default gen_random_uuid(), workspace uuid not null, seat uuid not null, request uuid not null,
 created_at timestamptz default now(), status text not null default 'Queued', eta int not null default 20,
 details jsonb not null, foreign key(workspace,seat) references erp_private.dining_tables,
 unique(workspace,request)
);
create unique index dining_open on erp_private.dining_orders(workspace,seat) where status not in ('Completed','Cancelled');
create index dining_history on erp_private.dining_orders(workspace,created_at desc);
revoke all on erp_private.dining_sites,erp_private.dining_tables,erp_private.dining_chefs,erp_private.dining_orders from public,anon,authenticated;

create function erp_private.ticket(o erp_private.dining_orders) returns jsonb language sql stable set search_path='' as $$
 select o.details || jsonb_build_object('id',o.id,'created_at',o.created_at,'status',o.status,'eta',o.eta,'paid',o.status='Completed')
$$;
create function public.dining(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 w uuid; actor text; mail text; site erp_private.dining_sites; seatrow erp_private.dining_tables; ticket erp_private.dining_orders;
 company text:=lower(trim(p->>'company')); guest text:=trim(p->>'name'); req uuid:=(p->>'request')::uuid;
 item jsonb; product jsonb; lines jsonb:='[]'; amount numeric:=0; n int; reserved int; next_state text:=p->>'status';
 web text:=coalesce(trim(p->>'online'),''); who text:=lower(trim(p->>'email')); biz public.businesses;
begin
 if octet_length(p::text)>1200000 then raise exception 'Request too large'; end if;
 select lower(email) into mail from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if action='assignments' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'status','active','industry','Restaurant','role','chef','modules',array['kitchen'],'trial_ends_at',b.trial_ends_at))
    from erp_private.dining_chefs c join public.businesses b on b.id=c.workspace where c.email=mail and b.plan='business' and b.status='active' and b.access_state='open' and 'kitchen'=any(b.modules)
    and (b.trial_ends_at is null or b.trial_ends_at>now())),'[]');
 end if;
 if action in ('menu','book','place','track') then
   select workspace into w from erp_private.dining_tables where token=(p->>'token')::uuid;
 else
   w:=(p->>'workspace')::uuid;
   actor:=public.business_role(w);
   if actor is null and exists(select from erp_private.dining_chefs where workspace=w and email=mail) then actor:='chef';end if;
   if coalesce(actor,'') not in ('owner','manager','chef') then raise exception 'Restaurant access required'; end if;
 end if;
 select * into biz from public.businesses where id=w and industry='Restaurant' and storage_mode='desktop' and status='active' and access_state='open'
   and (trial_ends_at is null or trial_ends_at>now()) and modules @> array['menu','orders','tables','kitchen','billing'];
 if not found or (actor='chef' and biz.plan<>'business') then raise exception 'Restaurant unavailable'; end if;
 if action in ('publish','sync','place','book','status') then perform pg_advisory_xact_lock(hashtextextended(w::text,0)); end if;
 select * into site from erp_private.dining_sites where workspace=w;
 if action='published' then return to_jsonb(site.workspace is not null);end if;
 if action in ('publish','sync') then
   if actor<>'owner' then raise exception 'Owner required';end if;
   if action='sync' and site.workspace is null then return null;end if;
   if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_typeof(p->'tables') is distinct from 'array' then raise exception 'Invalid menu';end if;
   if action='publish' then
     if web<>'' and (web !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$' or length(web)>500) then raise exception 'Use an HTTPS payment link';end if;
     if site.slug is not null and site.slug<>company then raise exception 'The published address is fixed to protect printed codes'; end if;
     insert into erp_private.dining_sites(workspace,slug,online,items) values(w,company,web,p->'items')
      on conflict(workspace) do update set items=excluded.items,online=excluded.online,updated=now();
   else
     update erp_private.dining_sites set items=p->'items',updated=now() where workspace=w;
   end if;
   update erp_private.dining_tables set enabled=false where workspace=w;
   for item in select value from jsonb_array_elements(p->'tables') loop
     insert into erp_private.dining_tables(workspace,id,name,occupied) values(w,(item->>'id')::uuid,item->>'name',coalesce((item->>'occupied')::boolean,false))
      on conflict(workspace,id) do update set name=excluded.name,enabled=true,occupied=excluded.occupied;
   end loop;
   return 'true';
 elsif action='chef' then
   if actor<>'owner' or biz.plan<>'business' or who is null or who !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(who)>254 then raise exception 'Business owner and valid chef email required';end if;
   if p->>'remove'='true' then delete from erp_private.dining_chefs where workspace=w and email=who;
   else
     if exists(select from auth.users u join erp_private.members m on m.user_id=u.id where lower(u.email)=who and m.business_id=w) or who=mail then raise exception 'Use a dedicated chef account without another workspace role';end if;
     insert into erp_private.dining_chefs values(w,who) on conflict do nothing;
   end if;
   return 'true';
 elsif action='board' then
   return jsonb_build_object('company',coalesce(site.slug,''),'online',case when actor='owner' then site.online else '' end,
     'chefs',coalesce((select jsonb_agg(email) from erp_private.dining_chefs where workspace=w and actor='owner'),'[]'),
     'tables',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'token',case when actor='owner' then token end,'guest',case when until_at>now() then guest_name end,'until',until_at) order by name)
        from (select id,name,token,until_at,t.guest guest_name from erp_private.dining_tables t where workspace=w and enabled and actor<>'chef') z),'[]'),
     'orders',coalesce((select jsonb_agg(case when actor='chef' then erp_private.ticket(o)-'payment'-'total'-'paid' else erp_private.ticket(o) end order by created_at desc)
       from erp_private.dining_orders o where workspace=w and (status not in ('Completed','Cancelled') or (actor<>'chef' and created_at>now()-interval '30 days'))),'[]'));
 elsif action='status' then
   select * into ticket from erp_private.dining_orders where workspace=w and id=(p->>'id')::uuid for update;
   if not found or next_state is null or (actor='chef' and next_state not in ('Preparing','Ready')) then raise exception 'Action unavailable';end if;
   if ticket.status=next_state then return 'true'; end if;
   if not ((ticket.status,next_state) in (('Queued','Preparing'),('Preparing','Ready'),('Ready','Served'),('Served','Completed'),('Queued','Cancelled'),('Preparing','Cancelled'),('Ready','Cancelled'))) then raise exception 'Order status changed. Refresh the queue.';end if;
   update erp_private.dining_orders set status=next_state,eta=greatest(1,least(240,coalesce((p->>'eta')::int,eta))) where id=ticket.id;
   return 'true';
 end if;
 select * into seatrow from erp_private.dining_tables where token=(p->>'token')::uuid and workspace=w;
 if not found then raise exception 'Table unavailable';end if;
 if action='track' then
   select * into ticket from erp_private.dining_orders where workspace=w and seat=seatrow.id and id=(p->>'id')::uuid;
   if not found then raise exception 'Order not found';end if;
   return erp_private.ticket(ticket);
 end if;
 if site.slug is distinct from company or not seatrow.enabled then raise exception 'Table unavailable';end if;
 if action='place' then
   select * into ticket from erp_private.dining_orders where workspace=w and request=req and seat=seatrow.id;
   if found then return erp_private.ticket(ticket);end if;
 end if;
 if seatrow.occupied or (seatrow.until_at>now() and seatrow.hold is distinct from req) or exists(select from erp_private.dining_orders where workspace=w and seat=seatrow.id and status not in ('Completed','Cancelled')) then
   if action='menu' then return jsonb_build_object('name',biz.name,'table',seatrow.name,'busy',true,'items','[]'::jsonb,'online',site.online,
    'orderId',(select id from erp_private.dining_orders where workspace=w and seat=seatrow.id and request=req));end if;
   raise exception 'This table is occupied. Please ask your server.';
 end if;
 if action='menu' then
   return jsonb_build_object('name',biz.name,'table',seatrow.name,'online',site.online,'busy',false,'items',
      coalesce((select jsonb_agg(v-'capacity'-'portions') from jsonb_array_elements(site.items) v),'[]'));
 end if;
 if req is null or coalesce(length(guest),0) not between 1 and 60 then raise exception 'Enter your name';end if;
 if action='book' then
   update erp_private.dining_tables set hold=req,guest=trim(p->>'name'),until_at=now()+interval '10 minutes' where token=seatrow.token;
   return jsonb_build_object('until',now()+interval '10 minutes');
 end if;
 if action is distinct from 'place' or seatrow.hold is distinct from req or seatrow.until_at<=now() then raise exception 'Check in again to place an order';end if;
 if coalesce(p->>'payment','') not in ('cash','online') or (p->>'payment'='online' and site.online='') or length(p->>'notes')>200 or jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 50 then raise exception 'Check your payment and items';end if;
 for item in select value from jsonb_array_elements(p->'items') loop
   select value into product from jsonb_array_elements(site.items) where value->>'id'=item->>'id';
   n:=(item->>'qty')::int;
   if product is null or product->>'available' is distinct from 'true' or n is null or n not between 1 and 20 or lines @> jsonb_build_array(jsonb_build_object('id',item->>'id')) then raise exception 'Item unavailable or invalid quantity';end if;
   select coalesce(sum((v->>'qty')::int),0) into reserved from erp_private.dining_orders o cross join lateral jsonb_array_elements(o.details->'items') v where o.workspace=w and o.status not in ('Cancelled','Completed') and v->>'id'=item->>'id';
   if n+reserved>(product->>'capacity')::int then raise exception 'Insufficient stock for %',product->>'name';end if;
   amount:=amount+n*(product->>'price')::numeric;
   lines:=lines||jsonb_build_object('id',product->>'id','name',product->>'name','qty',n,'price',product->'price');
 end loop;
 -- Serialize checkout per restaurant and include other dishes using the same ingredient.
 if exists(
   with demand as (
     select v from jsonb_array_elements(lines) v
     union all
     select v from erp_private.dining_orders o cross join lateral jsonb_array_elements(o.details->'items') v
       where o.workspace=w and o.status not in ('Cancelled','Completed')
   )
   select 1 from demand d join jsonb_array_elements(site.items) m on m->>'id'=d.v->>'id'
     cross join lateral jsonb_each_text(m->'portions') fraction
   group by fraction.key having sum(fraction.value::numeric*(d.v->>'qty')::int)>1.0000000001
 ) then raise exception 'Not enough ingredients for this combination. Please adjust your order.';end if;
 insert into erp_private.dining_orders(workspace,seat,request,details) values(w,seatrow.id,req,jsonb_build_object('table',seatrow.name,'tableId',seatrow.id,'name',guest,'notes',coalesce(p->>'notes',''),'payment',p->>'payment','items',lines,'total',amount)) returning * into ticket;
 update erp_private.dining_tables set hold=null,guest=null,until_at=null where token=seatrow.token;
 return erp_private.ticket(ticket);
end $$;
revoke all on function public.dining(text,jsonb) from public;
grant execute on function public.dining(text,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
commit;
