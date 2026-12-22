# Supabase authentication setup

This project uses Supabase Auth for admin and agent accounts. Apply the profile migrations and deploy both Edge Functions before testing username sign-in or creating cloud agents.

## 1. Configure Supabase Auth

In the Supabase dashboard:

- Enable email confirmations and configure a working email provider before creating accounts.
- Under **Authentication → Email Templates → Confirm signup**, set the subject to `Your UPshop email confirmation code` and use the contents of `supabase/templates/confirmation.html`. The template must include `{{ .Token }}` and must not use `{{ .ConfirmationURL }}`.
- Under **Authentication → Sign In / Providers → Auth Providers → Email**, set **Email OTP expiration** to **600 seconds**. Supabase sends six-digit email OTPs by default; the `otp_length = 6` setting in `supabase/config.toml` applies to local development.

The same OTP length, expiry, subject, and template are declared in `supabase/config.toml` for local Supabase development. Hosted Supabase projects do not receive Auth email settings from SQL migrations, so set them in the dashboard as described above. Signup verification uses a code and does not require an email redirect URL.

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
3. `202612130001_business_data_and_product_photos.sql`
4. `202612170001_repair_agent_profiles.sql`

If using the Supabase SQL Editor, run each unapplied file once, in order. If the first or second migration was already applied, do not rerun it; continue with the next unapplied migration. The linked project's CLI dry run currently lists all three earlier files as pending even though the profile migrations were run manually. Do not use `supabase db push` until that migration history has been reconciled; apply only the third and fourth migrations in the SQL Editor if they are still unapplied.

The second migration assigns existing accounts a username based on the part of their email before `@`. Check that username in `public.profiles` if an existing user cannot sign in.

The third migration adds business-scoped tables and the private `product-photos` Storage bucket. It also grants `service_role` permission to read `public.profiles`, which is required by username sign-in. Review its preview before applying it to production. Business records and photos remain local until the desktop and mobile sync clients are implemented; see [supabase-data-sync.md](./supabase-data-sync.md).

The fourth migration repairs existing agent profile ownership and copies the owning admin's current business details onto each agent profile.

Email confirmation codes are managed and verified by Supabase Auth; no application database table or migration is needed for them.

## 4. Deploy the Edge Functions

Install and authenticate with the Supabase CLI, then link the project:

```sh
supabase login
supabase link --project-ref <project-ref>
```

Deploy the functions:

```sh
supabase functions deploy login-with-username
supabase functions deploy agent-accounts
```

Supabase provides the Edge Functions' `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Do not copy the service-role key into app configuration or share it.

## 5. Verify the setup

1. Confirm the existing admin has a profile row and a username in `public.profiles`.
2. Register a test account and enter the six-digit email code on `/verify-email`.
3. Sign in with an existing admin username and password while online.
4. From the admin account, create a test agent with a unique username, email, and password.
5. Have the agent enter their six-digit email code on `/verify-email`, then sign in with their username and password.
6. Confirm the app identifies the agent as an agent and shows only that admin's agents in account management.

Email verification and the first successful online sign-in on each device require connectivity. The first successful online username/password sign-in also prepares that device for offline sign-in.
