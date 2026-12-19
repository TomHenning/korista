# The public demo

The demo is a Korista installation for a made-up choir, «Demokoret», that anyone can try
without an account. It is the [korista-choir](https://github.com/TomHenning/korista-choir)
template repository itself, deployed like any choir's installation (docs/GETTING-STARTED.md)
with its own Supabase project. That also proves the template works. Two things differ:

- **Shared sign-in.** The login page offers three accounts (member, editor, admin) instead
  of real sign-in. They share one password, which is public: it is in the app's code.
- **Hourly reset.** At every full hour the database is put back as it was, so whatever a
  visitor changes or writes is gone within the hour.

## How it is kept safe

Anyone can sign in, so the demo must not be useful for anything but trying Korista.

- **Demo mode is one setting.** The deploy variable `VITE_DEMO_PASSWORD` turns on the demo
  login page, and `scripts/deploy.sh` then sets the Worker's `DEMO` variable. A choir never
  sets it.
- **No files in, no accounts out.** With `DEMO` set, the Worker refuses uploads, file changes
  and deletes, and account deletion. Strangers cannot store files on the demo.
- **No real sign-in.** The demo's login page has no Google, Microsoft or e-mail sign-in, and
  sign-ups are turned off in its Supabase project.
- **No scripted sign-in.** The password is public, so the demo logins wait for Cloudflare
  Turnstile's check, which Supabase verifies (its captcha protection). The hourly reset also
  ends sessions older than an hour, so whoever got past the check once is out within two hours.
- **The reset stays in the database.** `demo_reset()` (`supabase/demo/seed.sql`) and the
  hourly pg_cron job need no keys outside Supabase. The function refuses to run if any user
  with an e-mail address outside `@example.org` exists, so it cannot empty a choir's
  database by mistake. API users cannot call it.
- **No push or e-mail.** The demo has no message webhook and no own e-mail sending.

Visitors can still write messages that others see until the next reset. That is the price of
a demo where things actually work.

## Setting it up

1. **Repository:** the korista-choir template repository. Its settings are its own: GitHub
   does not copy variables and secrets to the repositories made from it, and its deploy
   workflow passes `VITE_DEMO_PASSWORD`, which choirs leave unset.
2. **Supabase:** a new project. Under **Authentication → Sign In / Providers**, turn off
   **Allow new users to sign up**, and set the Site URL (GETTING-STARTED.md step 8). Do not
   create the message webhook.
3. **Turnstile:** in Cloudflare under **Turnstile**, add a widget (mode Managed) for the demo's
   host name, such as `korista-choir.pages.dev`. In Supabase under **Authentication → Attack
   Protection**, turn on **captcha protection** with provider Turnstile and the widget's secret
   key.
4. **Database:** in the SQL Editor, run every file in `supabase/migrations/` in order, then
   `supabase/demo/seed.sql`, then `supabase/demo/supabase.sql` with `DEMO_PASSWORD` replaced
   by the demo password (a random string; `openssl rand -hex 12`).
5. **Cloudflare and GitHub:** as GETTING-STARTED.md steps 4 to 7, plus the variable
   `VITE_DEMO_PASSWORD` with the same password, `VITE_TURNSTILE_SITE_KEY` with the widget's
   site key, and `VITE_CHOIR_NAME` = `Demokoret`. The Worker
   needs its four secrets like any installation; `HOOK_SECRET` is just a random string
   (`openssl rand -hex 32`), since no webhook sends it.

## Keeping it up to date

- **Upgrading** works as for any installation: run the migration files the release note lists
  in the demo's Supabase project, then move the deploy action's pin (docs/RELEASES.md).
- **When the schema changes**, `test/db/demo.test.ts` runs `demo_reset()` on the new schema;
  update `seed.sql` until it passes, then run the new `seed.sql` in the demo's project (it only
  replaces the functions).
- **Check the job** in Supabase under **Integrations → Cron** (or
  `SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;`).
