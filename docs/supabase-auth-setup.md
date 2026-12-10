# Supabase authentication setup

This project uses Supabase Auth for admin and agent accounts. Apply the profile migrations and deploy both Edge Functions before testing username sign-in or creating cloud agents.

## 1. Configure Supabase Auth

In the Supabase dashboard, open **Authentication → URL Configuration**:

- Set the **Site URL** to the app's public URL.
- Add the app's login URL to **Redirect URLs** (for local development, `http://localhost:9002/login`; add the production URL separately).
- Enable email confirmations and configure a working email provider before creating agent accounts.

The agent confirmation link redirects to `AUTH_REDIRECT_URL` when that Edge Function secret is set. Otherwise, it defaults to `http://localhost:9002/login`. The redirect must be in Supabase's allowed Redirect URLs.

## 2. Configure the app

The app's `.env.local` needs these client-side values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

Restart the app after editing `.env.local`. Never put the Supabase service-role key in this file or expose it to the browser.

## 3. Apply the profile migrations

Apply the SQL files in `supabase/migrations` in timestamp order:

1. `202612110001_profiles.sql`
2. `202612110002_usernames_and_agents.sql`

If using the Supabase SQL Editor, run each file once, in order. If the first migration was already applied, do not run it again; apply only the second migration. If using the Supabase CLI, link the project and run `supabase db push` only when the remote migration history accurately reflects which migrations have already been applied.

The second migration assigns existing accounts a username based on the part of their email before `@`. Check that username in `public.profiles` if an existing user cannot sign in.

## 4. Deploy the Edge Functions

Install and authenticate with the Supabase CLI, then link the project:

```sh
supabase login
supabase link --project-ref <project-ref>
```

Set the confirmation redirect to the app's login URL, then deploy:

```sh
supabase secrets set AUTH_REDIRECT_URL=https://<your-app-host>/login
supabase functions deploy login-with-username
supabase functions deploy agent-accounts
```

For local development, set `AUTH_REDIRECT_URL=http://localhost:9002/login` instead. Supabase provides the Edge Functions' `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Do not copy the service-role key into app configuration or share it.

## 5. Verify the setup

1. Confirm the existing admin has a profile row and a username in `public.profiles`.
2. Sign in with that username and password while online.
3. From an admin account, create a test agent with a unique username, email, and password.
4. Confirm the agent from the email link, then sign in with the agent's username and password.
5. Confirm the app identifies the agent as an agent and shows only that admin's agents in account management.

The first successful online sign-in on each device also prepares that device for offline username/password sign-in. Agent email confirmation and the initial online sign-in require connectivity.
