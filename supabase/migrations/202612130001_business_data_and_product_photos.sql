create or replace function public.current_business_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(profile.admin_id, profile.id)
  from public.profiles as profile
  where profile.id = (select auth.uid())
    and profile.account_role in ('admin', 'agent')
  limit 1;
$$;

revoke all on function public.current_business_id() from public;
grant execute on function public.current_business_id() to authenticated;
grant select on public.profiles to service_role;

create table if not exists public.products (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  category text not null default 'General',
  type text not null default 'Standard',
  price numeric not null default 0 check (price >= 0),
  buying_price numeric not null default 0 check (buying_price >= 0),
  box_buying_price numeric not null default 0 check (box_buying_price >= 0),
  box_selling_price numeric not null default 0 check (box_selling_price >= 0),
  pieces_per_box integer not null default 1 check (pieces_per_box > 0),
  warehouse_stock integer not null default 0 check (warehouse_stock >= 0),
  shop_stock integer not null default 0 check (shop_stock >= 0),
  min_stock_level integer not null default 5 check (min_stock_level >= 0),
  image_path text,
  expiry_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id)
);

create table if not exists public.product_types (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  product_name text not null,
  type_name text not null default 'Standard',
  buying_price numeric not null default 0 check (buying_price >= 0),
  price numeric not null default 0 check (price >= 0),
  warehouse_stock integer not null default 0 check (warehouse_stock >= 0),
  shop_stock integer not null default 0 check (shop_stock >= 0),
  pieces_per_box integer not null default 1 check (pieces_per_box > 0),
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.movements (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  product_name text not null,
  type_name text not null default 'Standard',
  quantity integer not null,
  type text not null,
  destination text not null,
  week text not null,
  timestamp timestamptz not null,
  expiry_date date,
  dismissed boolean not null default false,
  buying_price numeric not null default 0,
  selling_price numeric not null default 0,
  unit_type text,
  payment_mode text,
  supplier_name text,
  supplier_contact text,
  total_amount numeric not null default 0,
  transferred_by text,
  received_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.sales (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  week text not null,
  total numeric not null check (total >= 0),
  payment_method text not null default 'cash',
  cash_subtype text not null default 'hard_cash',
  cash_amount numeric not null default 0,
  credit_amount numeric not null default 0,
  customer_name text not null default 'Normal Customer',
  status text not null default 'paid',
  due_date timestamptz,
  amount_paid numeric not null default 0,
  dismissed boolean not null default false,
  timestamp timestamptz not null,
  updated_at timestamptz not null default now(),
  unique (id, business_id)
);

create table if not exists public.sale_items (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  sale_id text not null,
  product_id text not null,
  name text not null,
  type_name text not null default 'Standard',
  price numeric not null default 0,
  quantity integer not null check (quantity > 0),
  item_payment_mode text not null default 'inherit',
  selling_unit_type text not null default 'pieces',
  box_qty integer not null default 0,
  piece_qty integer not null default 0,
  box_selling_price numeric not null default 0,
  updated_at timestamptz not null default now(),
  foreign key (sale_id, business_id)
    references public.sales (id, business_id) on delete cascade
);

create table if not exists public.returns (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  sale_id text not null,
  product_name text not null,
  type_name text not null default 'Standard',
  quantity integer not null check (quantity > 0),
  amount numeric not null default 0,
  reason text,
  status text not null default 'reinstated',
  dismissed boolean not null default false,
  timestamp timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.creditors (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  supplier_name text not null,
  supplier_contact text,
  product_name text not null,
  type_name text not null default 'Standard',
  quantity integer not null default 0,
  unit_type text,
  buying_price numeric not null default 0,
  total_amount numeric not null default 0,
  amount_paid numeric not null default 0,
  payment_mode text not null default 'credit',
  payment_days integer not null default 0,
  due_date timestamptz,
  status text not null default 'unpaid',
  dismissed boolean not null default false,
  timestamp timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.partners (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  category text,
  contact_person text,
  phone text,
  email text,
  location text,
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  week text not null,
  total numeric not null check (total >= 0),
  payment_method text not null default 'cash',
  cash_subtype text not null default 'hard_cash',
  cash_amount numeric not null default 0,
  credit_amount numeric not null default 0,
  customer_name text not null default 'Normal Customer',
  status text not null default 'pending',
  due_date timestamptz,
  timestamp timestamptz not null,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.notes (
  id text primary key,
  business_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  content text not null,
  tags text,
  category text not null default 'general',
  is_pinned boolean not null default false,
  status text not null default 'active',
  due_date timestamptz,
  timestamp timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists products_business_updated_idx
  on public.products (business_id, updated_at);
create index if not exists product_types_business_updated_idx
  on public.product_types (business_id, updated_at);
create index if not exists movements_business_timestamp_idx
  on public.movements (business_id, timestamp desc);
create index if not exists sales_business_timestamp_idx
  on public.sales (business_id, timestamp desc);
create index if not exists sale_items_business_sale_idx
  on public.sale_items (business_id, sale_id);
create index if not exists returns_business_timestamp_idx
  on public.returns (business_id, timestamp desc);
create index if not exists creditors_business_timestamp_idx
  on public.creditors (business_id, timestamp desc);
create index if not exists partners_business_name_idx
  on public.partners (business_id, name);
create index if not exists orders_business_timestamp_idx
  on public.orders (business_id, timestamp desc);
create index if not exists notes_business_timestamp_idx
  on public.notes (business_id, timestamp desc);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'products',
    'product_types',
    'movements',
    'sales',
    'sale_items',
    'returns',
    'creditors',
    'partners',
    'orders',
    'notes'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from anon', table_name);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    execute format(
      'drop policy if exists "Business members manage business rows" on public.%I',
      table_name
    );
    execute format(
      'create policy "Business members manage business rows" on public.%I for all to authenticated using (business_id = (select public.current_business_id())) with check (business_id = (select public.current_business_id()))',
      table_name
    );
  end loop;
end
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-photos',
  'product-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Business members read product photos" on storage.objects;
create policy "Business members read product photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'product-photos'
    and (storage.foldername(name))[1] = (select public.current_business_id())::text
  );

drop policy if exists "Business members upload product photos" on storage.objects;
create policy "Business members upload product photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-photos'
    and (storage.foldername(name))[1] = (select public.current_business_id())::text
  );

drop policy if exists "Business members update product photos" on storage.objects;
create policy "Business members update product photos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'product-photos'
    and (storage.foldername(name))[1] = (select public.current_business_id())::text
  )
  with check (
    bucket_id = 'product-photos'
    and (storage.foldername(name))[1] = (select public.current_business_id())::text
  );

drop policy if exists "Business members delete product photos" on storage.objects;
create policy "Business members delete product photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-photos'
    and (storage.foldername(name))[1] = (select public.current_business_id())::text
  );
