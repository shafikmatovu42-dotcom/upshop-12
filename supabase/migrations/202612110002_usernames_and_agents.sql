alter table public.profiles
  add column if not exists username text,
  add column if not exists account_role text not null default 'admin',
  add column if not exists admin_id uuid references public.profiles (id) on delete cascade;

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
  onboarding_data,
  account_role,
  admin_id
)
select
  auth_user.id,
  coalesce(auth_user.email, ''),
  coalesce(auth_user.raw_user_meta_data ->> 'full_name', ''),
  coalesce(auth_user.raw_user_meta_data ->> 'business_name', ''),
  coalesce(auth_user.raw_user_meta_data ->> 'location', ''),
  coalesce(auth_user.raw_user_meta_data ->> 'motto', ''),
  coalesce(auth_user.raw_user_meta_data ->> 'operation_period_mode', 'weeks'),
  coalesce((auth_user.raw_user_meta_data ->> 'revenue_target')::numeric, 0),
  coalesce(auth_user.raw_user_meta_data ->> 'current_period', 'Week 1'),
  coalesce(auth_user.raw_user_meta_data -> 'onboarding_data', '{}'::jsonb),
  case
    when auth_user.raw_app_meta_data ->> 'account_role' = 'agent' then 'agent'
    else 'admin'
  end,
  nullif(auth_user.raw_app_meta_data ->> 'admin_id', '')::uuid
from auth.users as auth_user
left join public.profiles as profile on profile.id = auth_user.id
where profile.id is null;

with cleaned_usernames as (
  select
    id,
    case
      when length(cleaned_name) >= 3 then cleaned_name
      else 'user'
    end as base_username
  from (
    select
      id,
      left(
        trim(both '_' from regexp_replace(lower(split_part(email, '@', 1)), '[^a-z0-9._-]+', '_', 'g')),
        20
      ) as cleaned_name
    from public.profiles
    where username is null or username = ''
  ) as cleaned_profiles
),
ranked_usernames as (
  select
    id,
    base_username,
    row_number() over (partition by base_username order by id) as duplicate_number
  from cleaned_usernames
)
update public.profiles as profile
set username = case
  when ranked.duplicate_number = 1 then ranked.base_username
  else left(ranked.base_username, 20) || '_' || left(replace(ranked.id::text, '-', ''), 8)
end
from ranked_usernames as ranked
where profile.id = ranked.id;

update auth.users as auth_user
set raw_user_meta_data = coalesce(auth_user.raw_user_meta_data, '{}'::jsonb)
  || jsonb_build_object('username', profile.username)
from public.profiles as profile
where profile.id = auth_user.id
  and coalesce(auth_user.raw_user_meta_data ->> 'username', '') = '';

alter table public.profiles
  alter column username set not null;

do $$
begin
  alter table public.profiles
    add constraint profiles_username_format
    check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter table public.profiles
    add constraint profiles_account_role_check
    check (account_role in ('admin', 'agent'));
exception
  when duplicate_object then null;
end
$$;

create unique index if not exists profiles_username_unique
  on public.profiles (username);

create index if not exists profiles_admin_id_idx
  on public.profiles (admin_id);

drop policy if exists "Users can read their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "Users can read their account profiles" on public.profiles;
drop policy if exists "Users can update their own profile fields" on public.profiles;

create policy "Users can read their account profiles"
  on public.profiles for select
  using ((select auth.uid()) = id or (select auth.uid()) = admin_id);

create policy "Users can update their own profile fields"
  on public.profiles for update
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

revoke update on public.profiles from authenticated;
grant update (
  username,
  full_name,
  business_name,
  location,
  motto,
  operation_period_mode,
  revenue_target,
  current_period,
  photo_url
) on public.profiles to authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  metadata jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  app_metadata jsonb := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  resolved_role text := case
    when app_metadata ->> 'account_role' = 'agent' then 'agent'
    else 'admin'
  end;
  resolved_admin_id uuid := nullif(app_metadata ->> 'admin_id', '')::uuid;
  owner_profile public.profiles%rowtype;
begin
  if resolved_role = 'agent' then
    if resolved_admin_id is null then
      raise exception 'Agent accounts require an owning admin';
    end if;

    select *
    into owner_profile
    from public.profiles
    where id = resolved_admin_id and account_role = 'admin';

    if not found then
      raise exception 'Agent account owner was not found';
    end if;
  end if;

  insert into public.profiles (
    id,
    email,
    username,
    full_name,
    business_name,
    location,
    motto,
    operation_period_mode,
    revenue_target,
    current_period,
    onboarding_data,
    account_role,
    admin_id
  )
  values (
    new.id,
    coalesce(new.email, ''),
    lower(coalesce(nullif(metadata ->> 'username', ''), 'user_' || left(replace(new.id::text, '-', ''), 8))),
    coalesce(metadata ->> 'full_name', ''),
    case when resolved_role = 'agent' then owner_profile.business_name else coalesce(metadata ->> 'business_name', '') end,
    case when resolved_role = 'agent' then owner_profile.location else coalesce(metadata ->> 'location', '') end,
    case when resolved_role = 'agent' then owner_profile.motto else coalesce(metadata ->> 'motto', '') end,
    case when resolved_role = 'agent' then owner_profile.operation_period_mode else coalesce(metadata ->> 'operation_period_mode', 'weeks') end,
    case when resolved_role = 'agent' then owner_profile.revenue_target else coalesce((metadata ->> 'revenue_target')::numeric, 0) end,
    case when resolved_role = 'agent' then owner_profile.current_period else coalesce(metadata ->> 'current_period', 'Week 1') end,
    case when resolved_role = 'agent' then '{}'::jsonb else coalesce(metadata -> 'onboarding_data', '{}'::jsonb) end,
    resolved_role,
    resolved_admin_id
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();
