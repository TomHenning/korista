# Setup and Deployment Guide

This is the full reference for setting up Korista. **Starting a new choir?** Follow
[GETTING-STARTED.md](GETTING-STARTED.md) instead: it sets the choir up with its own
installation repository from the korista-choir template, and links back here for details.
The steps below also cover deploying from a fork of Korista itself.

---

## 1. What you need

Before you start, create accounts on the following services (free accounts are usually sufficient for one choir):

- **GitHub** (with access to your copy of the repository)
- **Supabase** (<https://supabase.com>)
- **Cloudflare** (<https://dash.cloudflare.com>)
- **Google Cloud Console** (<https://console.cloud.google.com>), only if you want Google sign‑in
- **Microsoft Azure Portal** (<https://portal.azure.com>), only if you want Microsoft sign‑in
- **Node.js 20 or newer** installed on your computer (<https://nodejs.org>)

The daily cron job of the Worker keeps the free Supabase project active, so no separate scheduler is needed.

---

## 2. Create the Supabase project

1. Log in to [Supabase](https://supabase.com) and click **New project**.
2. Choose your organization and set a project name (for example, `<your-project>`).
3. Set a strong database password and store it safely in your password manager.
4. Select an EU region: either **`eu-north-1` (Stockholm)** or **`eu-central-1` (Frankfurt)**, to keep the data in the EU for GDPR compliance.
5. Click **Create new project** and wait for the database to provision.
6. In Supabase, go to **Project Settings → API Keys** (the page name may vary slightly in the dashboard):
   - Copy the **Project URL** (format: `https://<ref>.supabase.co`).
   - Copy the **Publishable key** (starts with `sb_publishable_`). This is used by the frontend.
   - Copy the **Secret key** (starts with `sb_secret_`). Keep this secret! It is used only by the Worker and never goes into the frontend.

---

## 3. Apply database migrations

The database schema is in `supabase/migrations/`. A new project runs every file in file name
order: `0001_schema.sql` creates the first tables, functions, policies and privileges, and
each later numbered file is one change. An existing installation never reruns a file: on an
upgrade it runs only the new files that the release note lists (docs/RELEASES.md).

You can apply the files in one of two ways.

### Option A: Using the Supabase CLI (recommended)

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

### Option B: Using the Supabase SQL Editor

1. Open your project in the Supabase Dashboard and click **SQL Editor**.
2. Open each file in `supabase/migrations/`, in file name order, paste its contents into the editor, then click **Run**.

> A database set up before the 1.0.0 release ran the older migrations that this file
> replaces (up to `0008_profile_guard_service_role.sql`). It already has the same schema: do not
> run `0001_schema.sql` there.

To verify, open **Table Editor** in Supabase and confirm that tables like `profiles`, `groups`, `songs`, `events`, and `messages` are present.

---

## 4. Sign‑in providers and URLs

### 4.1 URL Configuration

In Supabase, go to **Authentication → URL Configuration**:

1. **Site URL**: Enter your Cloudflare Pages URL (`https://<your-pages-project>.pages.dev`) or a custom domain if you have one.
2. **Redirect URLs**: Add the following URLs (one per line):
   - `https://<your-pages-project>.pages.dev/**`
   - `http://localhost:5173/**` (for local development)
   - If using a custom domain: `https://kor.example.no/**`
3. Click **Save**.

### 4.2 Google OAuth

Use the choir's own (or your private) Google account, not an employer's.

1. Go to [Google Cloud Console](https://console.cloud.google.com) and create a new project (e.g. `<your-choir>`).
2. Go to **Google Auth Platform → Branding**: fill in the app name, a user support e‑mail and a developer contact e‑mail. Under **Authorized domains**, add `supabase.co` (and your custom domain, if any).
3. Go to **Audience**: choose **External**, then click **Publish app**. While the app is in *Testing*, only the test users you list can sign in. The app asks only for name and e‑mail (`openid`, `email`, `profile`), so Google does not need to review it.
4. Go to **Clients → Create client**. Application type: **Web application**.
5. Under **Authorized redirect URIs**, paste the callback URL shown in the Supabase Dashboard under **Authentication → Providers → Google** (e.g. `https://<ref>.supabase.co/auth/v1/callback`).
6. Click **Create**, then copy the **Client ID** and **Client secret**.
7. In Supabase, under **Authentication → Providers → Google**:
   - Toggle **Enable Sign in with Google**.
   - Paste the Client ID and Client secret.
   - Click **Save**.

Google's sign‑in screen will say "continue to `<ref>.supabase.co`". Only a custom domain for Supabase (a paid feature) changes that.

### 4.3 Microsoft Azure OAuth

Register the app with the choir's own (or your private) Microsoft account, **not** a work or school account: an app registered in an employer's tenant belongs to that employer's directory. A private account may be asked to create a free Azure account first.

1. Go to [Azure Portal](https://portal.azure.com) and search for **Microsoft Entra ID**.
2. Select **App registrations → New registration**.
3. Name: `<your-choir> app`.
4. Supported account types: **Accounts in any Microsoft Entra ID tenant and personal Microsoft accounts**.
5. Redirect URI: Platform **Web**, URI = the callback URL shown in Supabase under **Authentication → Providers → Azure** (`https://<ref>.supabase.co/auth/v1/callback`).
6. Click **Register**. Copy the **Application (client) ID**.
7. Go to **Certificates & secrets → New client secret**. Add a description, choose the longest expiry (24 months), click **Add**, and copy the **Value** at once (it is shown only once).
   **The secret expires.** Put a reminder in the calendar a few weeks before; when it runs out, Microsoft sign‑in stops working until a new secret is pasted into Supabase.
8. Go to **Token configuration → Add optional claim → ID**, tick **email** and **xms_edov**, click **Add** (accept the Microsoft Graph permission it offers). Supabase needs to know that the e‑mail address is verified; without these claims sign‑in can fail for some accounts.
9. In Supabase, under **Authentication → Providers → Azure**:
   - Toggle **Enable Azure provider**.
   - Paste the Application (client) ID into **Client ID**.
   - Paste the secret value into **Secret Value**.
   - Leave **Azure Tenant URL** empty, or set it to `https://login.microsoftonline.com/common` (a full URL, not just `common`).
   - Click **Save**.

A member who signs in with Google or Microsoft using the same e‑mail address as before gets the same account: Supabase links the sign‑ins by verified e‑mail.

### 4.4 E‑mail magic link and SMTP

E‑mail magic link is enabled by default in Supabase.
*Important note:* Supabase's built‑in e‑mail service is strictly rate‑limited (few e‑mails per hour). For real choir use, go to **Authentication → SMTP Settings**, toggle **Enable Custom SMTP**, and enter your choir's SMTP host (e.g., from your web host, Postmark, SendGrid, or Resend).

---

## 5. Database webhook for messages

The Cloudflare Worker sends web push notifications when new messages are posted. To trigger this:

1. In Supabase, go to **Integrations → Database Webhooks**. The first time, click **Enable database webhooks**. Then click **Create a new hook**.
2. Name: `push_on_message`.
3. Table: `messages`.
4. Events: check **Insert**.
5. Type: **HTTP Request**.
6. Method: **POST**.
7. URL: `https://<your-worker-subdomain>.workers.dev/hooks/message` (you will deploy this Worker in step 9; you can update the URL later if you do not know it yet).
8. HTTP Headers: Add header:
   - Header: `x-hook-secret`
   - Value: a random string of 32 or more characters (e.g. generated by a password manager). You will set the same value as `HOOK_SECRET` in step 9.
9. Click **Create webhook**.

---

## 6. Make the first admin

Before invitation codes can be created, the choir must have one administrator:

1. Open the deployed app (or run `npm run dev` locally) and sign in once with your e‑mail or Google/Microsoft account.
2. After logging in, you will be redirected to the Join page with a `pending` status.
3. Open Supabase Dashboard → **SQL Editor**, and run:

```sql
update public.profiles
set status = 'active', role = 'admin'
where email = 'your-email@example.com';
```

4. Refresh the app. You are now an active administrator. Open the **Mer** (More) tab, then **Administrasjon** (Administration), to generate invitation codes for choir members.

---

## 7. Cloudflare R2 bucket

1. Open the [Cloudflare Dashboard](https://dash.cloudflare.com) and go to **Storage & databases → R2 Object Storage** in the sidebar.
2. Click **Create bucket**.
3. Bucket name: `korista-files` (the default `bucket_name` in `wrangler.toml`; to use another name, set the repository variable `R2_BUCKET`).
   *To use another name, set the repository variable `R2_BUCKET` to it (step 10) and use that name everywhere in this guide.*
4. Location: Automatic or Western Europe.
5. Click **Create Bucket**.

This bucket holds PDF scores, rehearsal audio, and daily database backups (under `backups/`).

---

## 8. Generate VAPID keys for web push

Generate a VAPID key pair for sending web push notifications:

```bash
npx @pushforge/builder vapid
```

The command prints a `publicKey` and a `privateKey`. Keep both keys handy.

- The **public key** goes into the GitHub repository variable `VITE_VAPID_PUBLIC_KEY` (step 10). It does not go into `wrangler.toml` or `.env`.
- The **private key** is saved as the secret `VAPID_PRIVATE_KEY` of the `send-push` Edge Function (step 9a).

---

## 9. Worker secrets (once)

The site and the files Worker are deployed by GitHub Actions (step 10). The Worker's four secrets are set once from your own computer and are never stored in GitHub:

1. Open a terminal in the root of the repository and sign in to Cloudflare:

```bash
npx wrangler login
```

2. Deploy the Worker once by hand so it exists, then set the secrets:

```bash
npx wrangler deploy

npx wrangler secret put SUPABASE_SECRET_KEY
# Paste your Supabase secret key (sb_secret_...)

npx wrangler secret put HOOK_SECRET
# Enter a long random string (e.g. `openssl rand -hex 32`); the webhook in step 5 sends the same value

npx wrangler secret put LINK_SECRET
# Enter a long random string (e.g. `openssl rand -hex 32`) used to sign download links

npx wrangler secret put PUSH_SECRET
# Enter a long random string (32 or more characters, e.g. openssl rand -hex 32); the send-push function gets the same value
```

3. Note the Worker URL (e.g. `https://korista-files.<subdomain>.workers.dev`). To give the Worker another name, set the repository variable `WORKER_NAME` (step 10) and add `--name <your-worker-name>` to the `wrangler deploy` and `wrangler secret put` commands above. If you created the database webhook in step 5 with a placeholder, update the webhook URL now.

With an installation repository there is no Korista checkout: let its deploy workflow create the
Worker first, then run only the `wrangler secret put` commands, each with `--name <your-worker-name>`,
from any folder.

Leave the `[vars]` placeholders in `wrangler.toml` as they are: the deploy fills in the real values from the repository variables.

---

## 9a. Push function (once)

The Supabase Edge Function `send-push` encrypts and sends web push notifications on behalf of the Worker. Its three secrets are set in Supabase under **Edge Functions → Secrets**, or with the [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase secrets set --remote=<project ref> \
  PUSH_SECRET=<same as the Worker> \
  VAPID_PRIVATE_KEY=<private VAPID key from step 8> \
  VAPID_SUBJECT=mailto:<contact address>
```

The GitHub Actions deploy workflow deploys the function automatically when the GitHub secret `SUPABASE_ACCESS_TOKEN` is set. Create this token at [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) with only the `edge_functions_write` permission.

Without this token, deploy the function manually from your terminal:

```bash
supabase functions deploy send-push --remote=<project ref> --no-verify-jwt --use-api
```

The function runs without JWT verification (`--no-verify-jwt`) because it checks `PUSH_SECRET` itself.

---

## 10. Deploy with GitHub Actions

`.github/workflows/ci.yml` runs the tests on every push and pull request. On pushes to `main` it also builds the site, deploys it to Cloudflare Pages, and deploys the files Worker. The Pages project is named by the optional repository variable `PAGES_PROJECT`; if it is not set, `korista` is used. The project is created on the first run. Database migrations are **not** applied by the workflow; run them manually (step 3) before pushing code that needs them.

1. In Cloudflare: **your user icon (top right) → Settings → API credentials → Create Token → Start from scratch →
   Start with an Account policy.** Under **Include**, pick your own account instead of *All accounts*, and tick
   **Cloudflare Pages → Edit** and **Workers Scripts → Edit** (both under *Developer Platform*; leave the separate
   *Workers* row empty). Copy the token (it is
   shown only once) and your **Account ID** (shown under **Compute → Workers & Pages**).
2. In GitHub: **Settings → Secrets and variables → Actions**.
   - **Secret** `CLOUDFLARE_API_TOKEN` = the token from the previous step. It may be a repository secret or a secret of the *production* environment.
   - **Secret** `SUPABASE_ACCESS_TOKEN` = the Supabase token from step 9a (optional: without it, deploy the function by hand).
   - **Variables** (repository variables):
     - `CLOUDFLARE_ACCOUNT_ID` = your Cloudflare account ID.
     - `VITE_SUPABASE_URL` = `https://<your-project-ref>.supabase.co`.
     - `VITE_SUPABASE_PUBLISHABLE_KEY` = the publishable key (never the secret key).
     - `VITE_FILES_API_URL` = the Worker URL from step 9, **no trailing slash**.
     - `VITE_VAPID_PUBLIC_KEY` = the VAPID public key from step 8.
     - `APP_ORIGIN` = the site origin, `https://<your-pages-project>.pages.dev` (or your custom domain). It must match the deployed site.
     - `VAPID_SUBJECT` = `mailto:<contact address of the choir>`.
     - **Optional variables**:
       - `VITE_CHOIR_NAME` – full choir name shown in the app.
       - `VITE_CHOIR_SHORT_NAME` – short choir name for the PWA manifest.
       - `VITE_BRAND_COLOR`, `VITE_BRAND_COLOR_DARK` – the choir's colour as `#rrggbb` for light and dark mode (buttons, active menu item, browser bar). Pick a lighter shade for dark mode.
       - `VITE_DEFAULT_LANGUAGE` – `nb` or `en`. The app follows each visitor's browser (Norwegian or English) and uses this language when the browser asks for neither. Default: `en`.
       - `PAGES_PROJECT` – Cloudflare Pages project name. If omitted, the workflow's default name is used.
3. Run the workflow: **Actions → CI → Run workflow** on `main`, or simply push to `main`. Until the token is set, only the tests run and the deploy job reports that it was skipped.
4. The site will be available at `https://<your-pages-project>.pages.dev`. Use that address in step 4.1 (sign‑in redirect URLs) and as `APP_ORIGIN`.

The security headers in `public/_headers` name the Worker's origin as `FILES_WORKER_ORIGIN`; the workflow fills it in from `VITE_FILES_API_URL`, so the file needs no editing.

*What these headers do:* they set a Content Security Policy (scripts only from the site itself, media and API calls only to Supabase and the files Worker), block framing (`X-Frame-Options: DENY`), stop MIME sniffing and enforce HTTPS.

---

## 11. Choir icons

The logo, the small mark next to page titles and the app icons are neutral defaults. Replace
them with your choir's own files of the same names and sizes: in an installation repository,
in its `branding/` folder; see [BRANDING.md](BRANDING.md) for the list. The app's displayed name
comes from the optional variables `VITE_CHOIR_NAME` and `VITE_CHOIR_SHORT_NAME`, set in step 10.

---

## 12. Custom domain (optional)

If using a custom domain (e.g. `kor.example.no`):

1. In Cloudflare, open **Compute → Workers & Pages →** your Pages project, then **Custom domains → Set up a custom domain**, and follow the instructions.
2. In GitHub, set the repository variable `APP_ORIGIN` to `https://kor.example.no`.
3. In Supabase **Authentication → URL Configuration**, set **Site URL** to `https://kor.example.no` and add it to the redirect URLs.
4. Run the workflow again (**Actions → CI → Run workflow**) so the Worker gets the new origin.

---

## 13. Verification test

Verify that the system is fully operational:

1. Open the app in your browser and sign in with the admin account.
2. Create an event in **Kalender** (Calendar) and confirm attendance.
3. In **Repertoar** (Repertoire), add a test song and upload a PDF score.
4. Open the score; verify that pages render correctly and you can add an annotation.
5. Go to **Meldinger** (Messages), post a message in a group.
6. On a mobile phone (or second browser):
   - Add the app to the home screen (on iPhone, iOS 16.4+ is required: tap **Share** → **Add to Home Screen**).
   - Sign in as a second user, open your profile page, and enable push notifications.
   - Send a message from the admin account and verify that the notification arrives.

---

## 14. Handover and ownership transfer

When transferring maintenance responsibility to another person:

- **Supabase**: In **Organization Settings → Members**, invite the successor as `Owner`. You can also transfer the specific project via **Project Settings → General → Transfer project**.
- **Cloudflare**: In **Manage Account → Members**, invite the successor as a `Super Administrator`. Once accepted, they can remove you.
- **Domain**: If registered on an external registrar, transfer domain ownership or delegate DNS.
- **GitHub**: In repository **Settings → Collaborators**, add the successor as Admin.
- **Secrets list**: Document all keys and secrets in the choir's password‑manager vault (1Password, Bitwarden, etc.). Never commit secrets to the git repository.

---

## 15. Backups and restore

### Automatic daily backups
The Cloudflare Worker runs the daily cron job at **06:00 UTC** (`crons = ['0 6 * * *']`):

- It exports all database tables to a JSON snapshot in R2 at `backups/YYYY-MM-DD.json`.
- It automatically prunes snapshots older than 30 days.
- It queries Supabase tables, which keeps the free Supabase project from pausing due to inactivity.

### Restoring data
1. Open Cloudflare Dashboard → **Storage & databases → R2 Object Storage → korista-files → backups/** (use your bucket name if you renamed it).
2. Download the desired `YYYY-MM-DD.json` file.
3. The JSON file contains arrays of rows for every table. To restore, a developer can run an import script or use the Supabase SQL editor to insert the records.

---

## 16. Costs and free‑tier limits

For a typical choir (up to around 50 active members), this stack usually runs entirely within the **free tier** of each provider:

- **Supabase Free Tier**:
  - 500 MB database space (a choir's text data typically takes < 20 MB).
  - 50 000 monthly active users.
  - Inactivity pause: prevented automatically by the daily 06:00 UTC backup cron job.
- **Cloudflare Free Tier**:
  - Pages: unlimited static bandwidth and requests.
  - Workers: 100 000 requests per day (a choir uses far less).
  - R2 Storage: 10 GB storage free, 10 million Class B read operations, and **0 egress fees**.
- *Always consult provider pricing pages for up‑to‑date limits.*

---

## 17. Troubleshooting

- **Login redirects fail or show “redirect_uri mismatch”**:
  Check **Authentication → URL Configuration** in Supabase. Make sure both the Pages origin (`https://<your-pages-project>.pages.dev/**`) and `http://localhost:5173/**` are in the list. `APP_ORIGIN` must match the origin of the deployed site.

- **File uploads fail or download link fails**:
  Ensure the user has role `editor` or `admin`. In `wrangler.toml`, verify that `APP_ORIGIN` matches the current browser origin. Ensure `FILES_WORKER_ORIGIN` was correctly replaced in `public/_headers` (the workflow does this automatically). Also confirm the R2 bucket name matches the one defined in `wrangler.toml` (`korista-files` by default, or the renamed bucket you are using).

- **No push notifications received**:
  Verify that the user enabled notifications in their profile. For iOS, ensure the app was added to the Home Screen. Check the Supabase **Integrations → Database Webhooks** logs to verify that calls to `/hooks/message` return HTTP 200. Ensure the `x-hook-secret` header matches the `HOOK_SECRET` Worker secret. The logs of the send-push function in Supabase (**Edge Functions → send-push → Logs**) show why a push failed. Check that the function has `PUSH_SECRET`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` set to the values described in step 9a.

- **Worker deployment fails**:
  Confirm that the Cloudflare API token has both *Pages Edit* and *Workers Scripts Edit* permissions and that `CLOUDFLARE_ACCOUNT_ID` is correct. Also double‑check that the R2 bucket name in `wrangler.toml` matches the bucket you created (or the renamed bucket you are using).

- **Deployed site is not the one you expect, or the deploy creates a new Pages project**:
  Check that the `PAGES_PROJECT` repository variable names the project you want (if it is unset, the workflow's default name is used). Check that `APP_ORIGIN` matches the address of that deployed site; both must match the deployed site.

- **PWA install button missing**:
  The site must be served over HTTPS from the origin defined in `APP_ORIGIN`, and the manifest must contain a name (provided via `VITE_CHOIR_NAME`/`VITE_CHOIR_SHORT_NAME`). Verify that the manifest is reachable (`https://<your-pages-project>.pages.dev/manifest.webmanifest`).

If problems persist, review the CI logs for error details and ensure all repository variables and secrets are correctly set.
