-- Read-path test only. Bulk fixture insertion intentionally omits trigger overhead.
insert into auth.users(id,email) values ('00000000-0000-4000-a000-000000000001','owner@example.invalid'), ('00000000-0000-4000-a000-000000000002','other@example.invalid');
insert into public.businesses(id,owner_id,name,industry,modules,monthly,status)
select id,id,'Fixture','Company','{crm}',500,'active' from auth.users;
begin;
set local session_replication_role=replica;
insert into public.records (business_id,module,data,created_at)
select case when i%10=0 then '00000000-0000-4000-a000-000000000002'::uuid else '00000000-0000-4000-a000-000000000001'::uuid end,
'crm',jsonb_build_object('name','Contact '||i,'stage','Lead'),'2025-01-01'::timestamptz+i*interval '1 second'
from generate_series(1,1000000) i;
commit;
analyze public.records;
select count(*) as fixture_rows, pg_size_pretty(pg_total_relation_size('public.records')) as footprint from public.records;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-4000-a000-000000000001';
do $$begin
if exists(select 1 from public.records where business_id='00000000-0000-4000-a000-000000000002') then raise exception 'Tenant isolation failure'; end if;
if not exists(select 1 from public.records where business_id='00000000-0000-4000-a000-000000000001') then raise exception 'Owner cannot read'; end if;
end $$;
explain (analyze, buffers) select id,module,data,created_at from public.records
where business_id='00000000-0000-4000-a000-000000000001'
order by created_at desc,id limit 500;
explain (analyze, buffers) select id,module,data,created_at from public.records
where business_id='00000000-0000-4000-a000-000000000001'
and (created_at<'2025-01-02 00:00:00+00' or (created_at='2025-01-02 00:00:00+00' and id>'00000000-0000-0000-0000-000000000000'))
order by created_at desc,id limit 500;
explain (analyze, buffers) select id,module,data,created_at from public.records
where business_id='00000000-0000-4000-a000-000000000001'
and created_at<='2025-01-02 00:00:00+00'
and (created_at<'2025-01-02 00:00:00+00' or id>'00000000-0000-0000-0000-000000000000')
order by created_at desc,id limit 500;
