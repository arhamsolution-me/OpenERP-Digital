create table erp_private.counter_tickets(
 workspace uuid references public.businesses(id) on delete cascade,
 id uuid, details jsonb not null, stage int check(stage between 1 and 3), updated timestamptz default now(),primary key(workspace,id));
alter table erp_private.counter_tickets enable row level security;
create function public.counter_kitchen(w uuid,op text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare t jsonb; states text[]:=array['Queued','Preparing','Ready']; n int;
begin
 if public.dining('published',jsonb_build_object('workspace',w)) is distinct from 'true'::jsonb then return '[]';end if;
 if op='sync' then
  if coalesce(public.business_role(w),'') not in ('owner','manager') then raise exception 'Manager required'; end if;
  delete from erp_private.counter_tickets where workspace=w and updated<now()-interval '24 hours';
  if not exists(select from erp_private.dining_chefs where workspace=w) then
    delete from erp_private.counter_tickets where workspace=w;
    return '[]';
  end if;
  for t in select value from jsonb_array_elements(p) loop
    n:=array_position(states,t->>'status');
    if n is null then delete from erp_private.counter_tickets where workspace=w and id=(t->>'id')::uuid;
    else
     insert into erp_private.counter_tickets as a values(w,(t->>'id')::uuid,t,n,now())
     on conflict(workspace,id) do update set stage=greatest(a.stage,n),updated=now(),details=t;
    end if;
  end loop;
 elsif op='advance' then
  update erp_private.counter_tickets set stage=stage+1,updated=now() where workspace=w and id=(p->>'id')::uuid and stage<3 and stage=array_position(states,p->>'status');
  if not found then raise exception 'Ticket has changed';end if;
 elsif op is distinct from 'list' then raise exception 'Unknown action';end if;
 return coalesce((select jsonb_agg(details||jsonb_build_object('status',states[stage])) from erp_private.counter_tickets where workspace=w and updated>now()-interval '24 hours'),'[]');
end $$;
revoke all on function public.counter_kitchen(uuid,text,jsonb) from public,anon;
grant execute on function public.counter_kitchen(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
