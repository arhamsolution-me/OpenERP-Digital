begin;
do $$
declare a uuid; u uuid:=gen_random_uuid();
begin
 select user_id into strict a from erp_private.admins limit 1;
 insert into auth.users(id,email) values(u,u||'@example.test');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'aal','aal1')::text,true);
 begin perform public.admin_archive_user(u,true,'test');raise sqlstate 'P0004' using message='AAL1 accepted';exception when raise_exception then if sqlerrm<>'Verified administrator required' then raise;end if;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'aal','aal2')::text,true);
 begin perform public.admin_archive_user(a,true,'test');raise sqlstate 'P0004' using message='Admin archived';exception when raise_exception then if sqlerrm<>'Protected administrator' then raise;end if;end;
 perform public.admin_archive_user(u,true,'test');
 if not exists(select 1 from erp_private.user_access where user_id=u and suspended and archived_at is not null) then raise exception 'Archive failed';end if;
 perform public.admin_archive_user(u,false,'test');
 if not exists(select 1 from erp_private.user_access where user_id=u and not suspended and archived_at is null) then raise exception 'Restore failed';end if;
 perform public.admin_summary();
end $$;
rollback;
