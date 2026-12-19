-- The public demo's sign-in and hourly reset (docs/DEMO.md). Run this file once in the demo's
-- Supabase project, after seed.sql, with DEMO_PASSWORD replaced by the demo's password (the
-- same value as the deploy variable VITE_DEMO_PASSWORD). Supabase only: it uses the auth
-- schema's own columns, pgcrypto and pg_cron.
--
-- The file runs in one transaction. demo_reset_logins() refuses when a user is outside the demo
-- (the shared accounts are restored by demo_reset() first).

BEGIN;

-- Gives the three shared demo accounts e-mail and password sign-in, and puts the password
-- back if a visitor changed it.
CREATE OR REPLACE FUNCTION demo_reset_logins() RETURNS void
LANGUAGE plpgsql SET search_path = public, extensions AS $$
BEGIN
  -- demo_reset() has already given the shared logins their addresses back.
  IF EXISTS (SELECT 1 FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.org') THEN
    RAISE EXCEPTION 'demo_reset_logins: this database has users outside the demo; refusing to set up logins';
  END IF;

  -- Supabase Auth fails ("Database error querying schema") on a user whose token columns or
  -- timestamps are NULL, as they are for users made by seed.sql.
  UPDATE auth.users
  SET instance_id = '00000000-0000-0000-0000-000000000000',
      created_at = coalesce(created_at, now()),
      updated_at = coalesce(updated_at, now()),
      aud = 'authenticated',
      role = 'authenticated',
      confirmation_token = '', recovery_token = '', email_change = '', email_change_token_new = '',
      email_change_token_current = '', phone_change = '', phone_change_token = '',
      reauthentication_token = ''
  WHERE email LIKE '%@example.org';

  UPDATE auth.users
  SET encrypted_password = crypt('DEMO_PASSWORD', gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      raw_app_meta_data = '{"provider": "email", "providers": ["email"]}'
  WHERE id IN (demo_uuid(1), demo_uuid(2), demo_uuid(3));

  INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  SELECT u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
         'email', now(), now(), now()
  FROM auth.users u
  WHERE u.id IN (demo_uuid(1), demo_uuid(2), demo_uuid(3))
  ON CONFLICT (provider_id, provider) DO NOTHING;

  -- A session lives at most two hours, so a script that got past the captcha once cannot keep
  -- changing the demo. A visitor who signed in within the last hour stays signed in.
  DELETE FROM auth.sessions WHERE created_at < now() - interval '1 hour';
END;
$$;

REVOKE ALL ON FUNCTION demo_reset_logins() FROM PUBLIC, anon, authenticated;

SELECT demo_reset();
SELECT demo_reset_logins();

CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('demo-reset', '0 * * * *', 'SELECT demo_reset(); SELECT demo_reset_logins();');

COMMIT;
