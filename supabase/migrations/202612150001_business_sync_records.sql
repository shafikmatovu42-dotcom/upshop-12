create table if not exists public.business_sync_records (
  business_id uuid not null references public.profiles (id) on delete cascade,
  entity_type text not null check (
    entity_type in (
      'sale',
      'debtor',
      'debtor_payment',
      'creditor',
      'creditor_payment',
      'purchase'
    )
  ),
  entity_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  is_deleted boolean not null default false,
  primary key (business_id, entity_type, entity_id)
);

create index if not exists business_sync_records_updated_idx
  on public.business_sync_records (business_id, updated_at);

alter table public.business_sync_records enable row level security;
revoke all on table public.business_sync_records from anon;
grant select, insert, update, delete on table public.business_sync_records to authenticated;

drop policy if exists "Business members manage sync records"
  on public.business_sync_records;
create policy "Business members manage sync records"
  on public.business_sync_records
  for all to authenticated
  using (business_id = (select public.current_business_id()))
  with check (business_id = (select public.current_business_id()));
