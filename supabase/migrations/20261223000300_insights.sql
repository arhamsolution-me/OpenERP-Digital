-- Aggregate through the caller's RLS. No names, emails, notes, IDs, or
-- untrusted record text leave the database for the model.
create function public.business_metrics(workspace uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with visible as materialized (
    select id,module,data,created_at from public.records where business_id = workspace
  ), amounts as (
    select *,
      case when jsonb_typeof(data->'amount') = 'number' then (data->>'amount')::numeric else 0 end as amount,
      case when jsonb_typeof(data->'total') = 'number' then (data->>'total')::numeric else 0 end as total
    from visible
  ), inbound as (
    select data->>'stockId' as item,sum((data->>'quantity')::numeric) as quantity
    from visible where module='purchasing' and data->>'status'='Received' group by 1
  ), outbound as (
    select movement.key as item,sum(movement.value::numeric) as quantity
    from visible cross join lateral jsonb_each_text(case when module='orders' then data->'consumption' end) movement
    group by 1
  ), stock as (
    select (v.data->>'quantity')::numeric + coalesce(i.quantity,0) - coalesce(o.quantity,0) as units,
      (v.data->>'threshold')::numeric as threshold
    from visible v left join inbound i on i.item = v.id::text left join outbound o on o.item = v.id::text
    where v.module='inventory'
  )
  select jsonb_build_object(
    'as_of_utc',now() at time zone 'UTC',
    'enabled_modules',(select modules from public.businesses where id=workspace),
    'record_counts',(select jsonb_object_agg(module,n) from (select module,count(*) n from visible group by module) counts),
    'active_orders',count(*) filter (where module='orders' and data->>'status' in ('Queued','Preparing','Ready')),
    'paid_order_sales_pkr',coalesce(sum(total) filter (where module='orders' and data->>'payment'='Paid'),0),
    'order_sales_last_24h_pkr',coalesce(sum(total) filter (where module='orders' and data->>'payment'='Paid'
        and created_at >= now()-interval '24 hours'),0),
    'direct_receipts_pkr',coalesce(sum(amount) filter (where module='billing' and data->>'payment'='Paid'),0),
    'expenses_pkr',coalesce(sum(amount) filter (where module='expenses'),0),
    'unpaid_fees_pkr',coalesce(sum(amount) filter (where module='fees' and data->>'status'='Pending'),0),
    'unpaid_fee_count',count(*) filter (where module='fees' and data->>'status'='Pending'),
    'overdue_fees_utc',count(*) filter (where module='fees' and data->>'status'='Pending'
        and data->>'due' < to_char(now() at time zone 'UTC','YYYY-MM-DD')),
    'overdue_projects_utc',count(*) filter (where module='projects' and data->>'status'<>'Completed'
        and data->>'due' < to_char(now() at time zone 'UTC','YYYY-MM-DD')),
    'low_stock_count',(select count(*) from stock where units <= threshold),
    'blocked_projects',count(*) filter (where module='projects' and data->>'status'='Blocked'),
    'booked_appointments',count(*) filter (where module='appointments' and data->>'status'='Booked')
  ) from amounts
$$;
revoke all on function public.business_metrics(uuid) from public,anon;
grant execute on function public.business_metrics(uuid) to authenticated;
