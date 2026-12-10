create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  business_name text not null default '',
  location text not null default '',
  motto text not null default '',
  operation_period_mode text not null default 'weeks'
    check (operation_period_mode in ('weeks', 'months')),
  revenue_target numeric not null default 0,
  current_period text not null default 'Week 1',
  photo_url text not null default '',
  onboarding_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can read their own profile"
  on public.profiles for select
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles for update
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  metadata jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (
    id,
    email,
    full_name,
    business_name,
    location,
    motto,
    operation_period_mode,
    revenue_target,
    current_period,
    onboarding_data
  )
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(metadata ->> 'full_name', ''),
    coalesce(metadata ->> 'business_name', ''),
    coalesce(metadata ->> 'location', ''),
    coalesce(metadata ->> 'motto', ''),
    coalesce(metadata ->> 'operation_period_mode', 'weeks'),
    coalesce((metadata ->> 'revenue_target')::numeric, 0),
    coalesce(metadata ->> 'current_period', 'Week 1'),
    coalesce(metadata -> 'onboarding_data', '{}'::jsonb)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();
