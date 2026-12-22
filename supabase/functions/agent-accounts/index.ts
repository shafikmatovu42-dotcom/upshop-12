import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Agent service is not configured.' }, 500);
  }

  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Authentication is required.' }, 401);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !callerData.user) {
    return jsonResponse({ error: 'Your session is invalid or expired.' }, 401);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: callerProfile, error: callerProfileError } = await serviceClient
    .from('profiles')
    .select('account_role, email, full_name, business_name, location, motto, operation_period_mode, revenue_target, current_period, photo_url')
    .eq('id', callerData.user.id)
    .maybeSingle();

  if (callerProfileError) {
    console.error('Admin profile lookup failed:', callerProfileError.message);
    return jsonResponse({ error: 'Unable to verify business ownership.' }, 500);
  }
  if (!callerProfile || callerProfile.account_role !== 'admin') {
    return jsonResponse({ error: 'Only a business admin can manage agents.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid request body.' }, 400);
  }

  if (body.action === 'list') {
    const { data: agents, error } = await serviceClient
      .from('profiles')
      .select('id, username, email, full_name, created_at')
      .eq('admin_id', callerData.user.id)
      .eq('account_role', 'agent')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Agent list failed:', error.message);
      return jsonResponse({ error: 'Unable to load agents.' }, 500);
    }

    const listedAgents = await Promise.all(agents.map(async (agent) => {
      const { data: authData, error: authError } = await serviceClient.auth.admin.getUserById(agent.id);
      if (authError) {
        console.error('Agent verification status lookup failed:', authError.message);
      }
      return {
        id: agent.id,
        username: agent.username,
        email: agent.email,
        fullName: agent.full_name,
        createdAt: agent.created_at,
        status: authData.user?.email_confirmed_at ? 'Active' : 'Pending email confirmation',
      };
    }));

    return jsonResponse({ agents: listedAgents });
  }

  if (body.action === 'create') {
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';

    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      return jsonResponse({ error: 'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: 'Enter a valid agent email address.' }, 400);
    }
    if (password.length < 8) {
      return jsonResponse({ error: 'Agent password must be at least 8 characters.' }, 400);
    }
    if (!fullName) {
      return jsonResponse({ error: 'Agent full name is required.' }, 400);
    }

    const { data: created, error: createError } = await serviceClient.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      user_metadata: {
        username,
        full_name: fullName,
        business_name: callerProfile.business_name,
        location: callerProfile.location,
        motto: callerProfile.motto,
        operation_period_mode: callerProfile.operation_period_mode,
        revenue_target: callerProfile.revenue_target,
        current_period: callerProfile.current_period,
        photo_url: callerProfile.photo_url,
        business_owner_email: callerProfile.email,
        business_owner_full_name: callerProfile.full_name,
        business_owner_photo_url: callerProfile.photo_url,
      },
      app_metadata: {
        account_role: 'agent',
        admin_id: callerData.user.id,
      },
    });

    if (createError || !created.user) {
      console.error('Agent account creation failed:', createError?.message);
      return jsonResponse({ error: 'Could not create agent. Check whether the email or username is already in use.' }, 409);
    }

    const { error: profileError } = await serviceClient.from('profiles').upsert({
      id: created.user.id,
      email,
      username,
      full_name: fullName,
      business_name: callerProfile.business_name,
      location: callerProfile.location,
      motto: callerProfile.motto,
      operation_period_mode: callerProfile.operation_period_mode,
      revenue_target: callerProfile.revenue_target,
      current_period: callerProfile.current_period,
      photo_url: callerProfile.photo_url,
      account_role: 'agent',
      admin_id: callerData.user.id,
    }, { onConflict: 'id' });

    if (profileError) {
      const { error: cleanupError } = await serviceClient.auth.admin.deleteUser(created.user.id);
      if (cleanupError) {
        console.error('Unable to clean up agent account after profile save failed:', cleanupError.message);
      }
      console.error('Agent profile creation failed:', profileError.message);
      return jsonResponse({ error: 'Could not save the agent business profile.' }, 500);
    }

    const mailClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: emailError } = await mailClient.auth.resend({
      type: 'signup',
      email,
    });

    if (emailError) {
      const { error: cleanupError } = await serviceClient.auth.admin.deleteUser(created.user.id);
      if (cleanupError) {
        console.error('Unable to clean up unconfirmed agent account:', cleanupError.message);
      }
      console.error('Agent confirmation email failed:', emailError.message);
      return jsonResponse({ error: 'Agent account was not kept because the confirmation email could not be sent.' }, 502);
    }

    return jsonResponse({
      agent: {
        id: created.user.id,
        username,
        email,
        fullName,
        createdAt: created.user.created_at,
        status: 'Pending email confirmation',
      },
    }, 201);
  }

  if (body.action === 'delete') {
    const id = typeof body.id === 'string' ? body.id : '';
    if (!id) {
      return jsonResponse({ error: 'Agent id is required.' }, 400);
    }

    const { data: agent, error: agentError } = await serviceClient
      .from('profiles')
      .select('id')
      .eq('id', id)
      .eq('admin_id', callerData.user.id)
      .eq('account_role', 'agent')
      .maybeSingle();

    if (agentError) {
      console.error('Agent ownership check failed:', agentError.message);
      return jsonResponse({ error: 'Unable to verify agent ownership.' }, 500);
    }
    if (!agent) {
      return jsonResponse({ error: 'Agent not found for this business.' }, 404);
    }

    const { error } = await serviceClient.auth.admin.deleteUser(id);
    if (error) {
      console.error('Agent deletion failed:', error.message);
      return jsonResponse({ error: 'Unable to delete agent.' }, 500);
    }

    return jsonResponse({ success: true });
  }

  return jsonResponse({ error: 'Unknown agent action.' }, 400);
});
