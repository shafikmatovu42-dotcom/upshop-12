update public.profiles as agent_profile
set
  account_role = 'agent',
  admin_id = owner_profile.id,
  business_name = owner_profile.business_name,
  location = owner_profile.location,
  motto = owner_profile.motto,
  operation_period_mode = owner_profile.operation_period_mode,
  revenue_target = owner_profile.revenue_target,
  current_period = owner_profile.current_period,
  photo_url = owner_profile.photo_url,
  updated_at = now()
from auth.users as agent_user
join public.profiles as owner_profile
  on owner_profile.id = case
    when agent_user.raw_app_meta_data ->> 'admin_id' ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (agent_user.raw_app_meta_data ->> 'admin_id')::uuid
  end
  and owner_profile.account_role = 'admin'
where agent_profile.id = agent_user.id
  and agent_user.raw_app_meta_data ->> 'account_role' = 'agent';
