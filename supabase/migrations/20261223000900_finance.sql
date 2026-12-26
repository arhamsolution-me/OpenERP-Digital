-- A journal entry has one debit account, one credit account and one positive
-- amount. Its two legs cannot diverge. Correct an entry by posting its inverse.
create policy accounting_roles on public.records as restrictive
  for all to authenticated
  using (module <> 'accounting' or public.business_role(business_id) in ('owner','manager'))
  with check (module <> 'accounting' or public.business_role(business_id) in ('owner','manager'));

create unique index journal_reference on public.records (business_id, ((data->>'postingId')::uuid))
  where module = 'accounting';
create index journal_date on public.records (business_id, (data->>'date'), id)
  where module = 'accounting';

create function erp_private.check_journal() returns trigger language plpgsql set search_path = '' as $$
declare
  chart constant text[] := array['1000','1010','1100','1200','1500','2000','2100','3000','3100','4000','4100','4200','5000','5100','5200'];
  d jsonb;
  amount numeric;
begin
  if tg_op <> 'INSERT' then
    if old.module='accounting' then
      raise exception 'Journal entries are permanent. Post a reversing entry to correct a mistake.';
    end if;
    if tg_op='DELETE' then return old; end if;
  end if;
  if new.module <> 'accounting' then return new; end if;
  d := new.data;
  if (jsonb_typeof(d->'name') = 'string' and length(trim(d->>'name')) between 1 and 150
      and jsonb_typeof(d->'debit') = 'string' and jsonb_typeof(d->'credit') = 'string'
      and d->>'debit'=any(chart) and d->>'credit'=any(chart)
      and d->>'debit' <> d->>'credit'
      and (d->>'date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and (d->>'date')::date is not null
      and (d->>'postingId')::uuid is not null
      and jsonb_typeof(d->'amount')='number') is not true then
    raise exception 'Check the journal date, amount and accounts.';
  end if;
  amount := (d->>'amount')::numeric;
  if amount <= 0 or amount > 999999999999.99 or amount <> round(amount,2) then
    raise exception 'Enter a positive journal amount with up to two decimal places.';
  end if;
  return new;
end $$;
create trigger check_journal before insert or update or delete on public.records
  for each row execute function erp_private.check_journal();
