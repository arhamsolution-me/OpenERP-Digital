alter table public.modules
 add column category text,
 add column description text,
 add column fields jsonb not null default '[]' check(jsonb_typeof(fields)='array');
create function erp_private.validate_module() returns trigger language plpgsql set search_path='' as $$
begin
 if new.id !~ '^[a-z][a-z0-9_]{1,45}$' or new.id in ('overview','admin','team','constructor','prototype') then raise exception 'Invalid module ID'; end if;
 if exists(select 1 from unnest(new.requires) d where not exists(select 1 from public.modules m where m.id=d)) then raise exception 'Unknown dependency'; end if;
 if exists(with recursive deps(id) as (select unnest(new.requires) union select unnest(m.requires) from public.modules m join deps d on d.id=m.id) select 1 from deps where id=new.id) then raise exception 'Circular dependency'; end if;
 return new;
end $$;
create trigger validate_module before insert or update on public.modules for each row execute function erp_private.validate_module();
