# Getting started: Korista for your choir

This guide takes you from nothing to a running app for your choir. It takes an evening. You
need no programming, only a few accounts and some copying and pasting. The free tiers of
Supabase, Cloudflare and GitHub are enough for one choir.

Want to see Korista first? The [demo](https://korista-choir.pages.dev) needs no account.

Your choir gets its own **installation repository**, made from the
[korista-choir](https://github.com/TomHenning/korista-choir) template. It holds only your logo,
your settings and a deploy workflow; the app itself comes from Korista at a release you choose.
New releases arrive as pull requests, so you decide when to upgrade.

`docs/SETUP.md` explains every step in more detail; this guide links to it where it helps.

## What you end up with

| Piece | Where | What it does |
| --- | --- | --- |
| The app | Cloudflare Pages, `https://<choir>.pages.dev` | What members open and install on their phones |
| Database and sign-in | Supabase | Members, songs, calendar, messages; who may see what |
| Files Worker | Cloudflare Workers, `https://<choir>-files.<account>.workers.dev` | Scores and recordings, push notifications, nightly backups |
| File storage | Cloudflare R2 | The scores, recordings and backups |
| Your repository | GitHub | Logo, settings, deploy |

## 1. Accounts

Create free accounts on [GitHub](https://github.com), [Supabase](https://supabase.com) and
[Cloudflare](https://dash.cloudflare.com). Install [Node.js](https://nodejs.org) (version 20 or
newer) on your computer; you need it once, in step 7.

Pick a short name for your choir in lower case, like `vestby-kor`. Below it is written
`<choir>`.

## 2. Your repository

1. Open [korista-choir](https://github.com/TomHenning/korista-choir) and click
   **Use this template → Create a new repository**.
2. Name it, for example `<choir>-korista`, and make it **private**.

The first run of its deploy workflow is skipped until the settings are in place (step 5).

## 3. Database (Supabase)

1. In Supabase, click **New project**. Choose an EU region (Stockholm or Frankfurt) and store
   the database password in your password manager.
2. Open **SQL Editor**. For each file in Korista's
   [`supabase/migrations/`](../supabase/migrations/), in number order (`0001_schema.sql` first),
   paste the whole file and click **Run**. Use the files from the release your repository is
   pinned to (see `.github/workflows/deploy.yml`).
3. Under **Project Settings → API Keys**, note the **Project URL**, the **publishable key**
   (`sb_publishable_…`) and the **secret key** (`sb_secret_…`). The secret key never goes into
   GitHub.

## 4. Cloudflare

1. **Storage & databases → R2 Object Storage → Create bucket**, named `<choir>-files`.
2. **Compute → Workers & Pages:** note your **account ID** and your workers.dev subdomain
   (`<account>.workers.dev`). Your Worker's address will be
   `https://<choir>-files.<account>.workers.dev`.
3. **Your user icon (top right) → Settings → API credentials → Create Token.** Name it
   `<choir>-deploy`, choose **Start from scratch → Start with an Account policy**, and under
   **Include** pick your own account instead of *All accounts*. Search the permission groups
   and tick **Cloudflare Pages → Edit** and **Workers Scripts → Edit** (both under *Developer
   Platform*; leave the separate *Workers* row empty). Create the token and copy it; it is
   shown only once.
4. Make the keys for push notifications on your computer:
   `npx @pushforge/builder vapid`. Keep the public and the private key.

## 5. Settings in GitHub

In your repository: **Settings → Environments → New environment** named `production`. In it
(or under **Settings → Secrets and variables → Actions**), add:

| Name | Kind | Value |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | The token from step 4 |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Your account ID |
| `SUPABASE_ACCESS_TOKEN` | Secret, optional | A Supabase token that deploys the push function (step 7a) |
| `VITE_SUPABASE_URL` | Variable | The Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Variable | The publishable key (never the secret key) |
| `VITE_FILES_API_URL` | Variable | `https://<choir>-files.<account>.workers.dev` (no trailing slash) |
| `VITE_VAPID_PUBLIC_KEY` | Variable | The public push key |
| `APP_ORIGIN` | Variable | `https://<choir>.pages.dev` |
| `VAPID_SUBJECT` | Variable | `mailto:` and the choir's contact address |
| `PAGES_PROJECT` | Variable | `<choir>` |
| `WORKER_NAME` | Variable | `<choir>-files` |
| `R2_BUCKET` | Variable | `<choir>-files` |
| `VITE_CHOIR_NAME` | Variable, optional | The choir's name as shown in the app |
| `VITE_CHOIR_SHORT_NAME` | Variable, optional | A short name for the phone's home screen |
| `VITE_BRAND_COLOR`, `VITE_BRAND_COLOR_DARK` | Variable, optional | The choir's colour as `#rrggbb`, for light and dark mode |
| `VITE_DEFAULT_LANGUAGE` | Variable, optional | `nb` or `en`: the language for visitors whose browser asks for neither (default `en`) |

## 6. First deploy

**Actions → Deploy → Run workflow.** It runs Korista's tests and deploys the site and the
Worker; this takes a few minutes. The app is then at `https://<choir>.pages.dev`, but nobody
can sign in until steps 7 and 8 are done.

## 7. Worker secrets

The Worker's secrets are set once from your computer and are never stored in GitHub:

```bash
npx wrangler login
npx wrangler secret put SUPABASE_SECRET_KEY --name <choir>-files   # the Supabase secret key
npx wrangler secret put HOOK_SECRET --name <choir>-files           # a long random string; also used in step 8
npx wrangler secret put LINK_SECRET --name <choir>-files           # another long random string
npx wrangler secret put PUSH_SECRET --name <choir>-files         # a long random string; also set in step 7a
```

A long random string: `openssl rand -hex 32`, or let your password manager make one.

## 7a. Push function (Supabase)

Web push notifications are encrypted and sent by the Supabase Edge Function `send-push`. The Worker decides who receives a message and calls the function with a shared secret.

In Supabase, **Edge Functions → Secrets**, add three secrets:

- `PUSH_SECRET`: the same secret as the Worker's `PUSH_SECRET`.
- `VAPID_PRIVATE_KEY`: the private push key from step 4.
- `VAPID_SUBJECT`: `mailto:` and the choir's contact address (same as the `VAPID_SUBJECT` variable).

If the GitHub secret `SUPABASE_ACCESS_TOKEN` is set, the deploy workflow deploys the function automatically. Create the token at [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) with only the `edge_functions_write` permission. Otherwise, deploy it by hand
with the [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase functions deploy send-push --remote=<project ref> --no-verify-jwt --use-api
```

## 8. Sign-in and notifications (Supabase)

1. **Authentication → URL Configuration:** set **Site URL** to `https://<choir>.pages.dev` and
   add it under **Redirect URLs** (SETUP.md 4.1).
2. E-mail sign-in works at once for testing; before you invite the choir, set up your own
   e-mail sending (SETUP.md 4.4). Google and Microsoft sign-in are optional (SETUP.md 4.2, 4.3).
3. **Integrations → Database Webhooks** (click *Enable* the first time): a webhook on `messages`, *Insert*, POST to
   `https://<choir>-files.<account>.workers.dev/hooks/message` with the header `x-hook-secret` set
   to your `HOOK_SECRET` (SETUP.md 5).

## 9. You become the first admin

Open the app and sign in. You land on a page that says you are waiting for approval. In the
Supabase SQL Editor, run (with your own e-mail address):

```sql
update public.profiles set status = 'active', role = 'admin' where email = 'you@example.com';
```

Reload the app. Under **Mer → Administrasjon** you make invitation codes for the members.
Go through the check in SETUP.md 13 before you invite everyone.

## 10. Your logo and privacy statement

- Replace the images in `branding/` with your own, keeping the names and sizes
  (`branding/README.md`), and push. The push deploys.
- Korista's `docs/personvern.md` is a privacy statement template in Norwegian. Fill it in
  for your choir and publish it where the members can read it.

## Upgrading

When Korista has a new release, Dependabot opens a pull request in your repository.

1. Read the release note's **Upgrade steps**. Run any SQL script it gives in the Supabase SQL
   Editor first.
2. Merge the pull request. The merge deploys the new version.

You can also upgrade by hand: change the commit and the version comment on the
`TomHenning/korista/deploy@…` line in `.github/workflows/deploy.yml`. More in
`docs/RELEASES.md`.
