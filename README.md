# Korista

Korista is a self‑hosted, installable web app (PWA) for choirs: calendar and attendance, repertoire with
scores and rehearsal tracks, messages and polls.
It was originally built for Ila Blandamannskor in Trondheim and provides its UI in Norwegian Bokmål and English, following each person's browser. It runs on hosted services only: Supabase for the database and authentication, Cloudflare Pages for static hosting, a Cloudflare Worker for file storage, push notifications and reminders, a Supabase Edge Function that encrypts and sends the push messages, and R2 for binary files. There is no server of your own to run.

## The name

**Korista** is Trøndelag dialect for "choristers": everyone who sings in the choir. The app brings
scores, rehearsal tracks, lyrics, the calendar and messages together for the whole choir. (The
Italian *corista*, "chorister", happens to mean nearly the same.)

> **Korista** er trøndersk for «korister»: alle som synger i koret. Appen samler noter, øvefiler,
> tekster, kalender og beskjeder for hele koret på ett sted. (Det italienske *corista*,
> «korsanger», ligger ikke langt unna.)

## Try the demo

**[korista-choir.pages.dev](https://korista-choir.pages.dev)** is Korista for a made-up choir,
«Demokoret». No account is needed: choose to try it as a member, an editor or an admin, and see
what each role can do. Everything you change is reset every hour. The demo opens in your
browser's language (Norwegian or English); the button under the login switches it. It works best on a phone, where it can also
be installed as an app.

<p>
  <img src="docs/images/demo-home.png" width="200" alt="Home page: the next rehearsals with buttons to answer whether you are coming">
  <img src="docs/images/demo-event.png" width="200" alt="A rehearsal: your answer and comment, and the replies counted per voice part">
  <img src="docs/images/demo-lyrics.png" width="200" alt="Lyrics with the lines for each voice part in its own colour">
  <img src="docs/images/demo-messages.png" width="200" alt="Messages to the whole choir and to groups">
</p>

To run Korista for your own choir, start with [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md).

## Features

- **Calendar & Attendance** – schedule rehearsals, concerts and other events; members can respond with yes/no/maybe. Members can subscribe to a private read-only calendar feed that syncs event changes and cancellations without including attendance.
- **Setlists** – concert programmes with songs, intervals and headings, linked to events; shown as chips in the repertoire, with a large-type programme view that keeps the screen on and prints cleanly.
- **Repertoire** – manage songs with PDF scores, audio rehearsal tracks and lyrics.
- **Annotations & Notes** – personal and shared notes on scores and lyrics, with group‑based sharing.
- **Group Messaging** – threaded messages per group with web‑push notifications.
- **Polls** – create polls (single or multiple choice) for groups.
- **Member Sign‑up** – invitation codes, pending‑approval flow, role & voice‑part assignment, profile pictures.
- **Admin pages** – manage members, invitation codes and groups.
- **Internationalisation** – UI strings in Norwegian Bokmål and English via i18next.
- **Offline support** – service worker caches the app shell, scores and audio files for offline use.
- **Responsive design** – mobile‑first layout, light/dark mode via `prefers-color-scheme`.

## Stack

- **Frontend**: Vite + React 19 + TypeScript (strict) + React Router 7 (library mode) – plain CSS with CSS variables and module CSS files.
- **Internationalisation**: i18next + react‑i18next (one namespace per feature).
- **Database & Auth**: Supabase (PostgreSQL, Row‑Level Security, Auth, Realtime).
- **File storage & push**: Cloudflare Worker + R2 bucket, JWT verification with `jose`; web‑push via VAPID (`@pushforge/builder`) in the Supabase Edge Function `send-push`.
- **Hosting**: Cloudflare Pages (static build) + Cloudflare Workers.
- **PWA**: `vite-plugin-pwa` (generateSW).
- **PDF rendering**: `pdfjs-dist`.
- **Testing**: Vitest, @testing-library/react, @electric-sql/pglite (Postgres in WASM) with a Supabase stub.

## Architecture (short)

```
                 ┌──► Cloudflare Pages   the app itself (static files)
Browser (PWA) ───┼──► Supabase           data, sign-in, realtime (Postgres with RLS)
                 └──► Cloudflare Worker  scores and audio in R2 (signed links)
                            │            private calendar feeds, push, daily reminders and backups
                            ├──► Supabase (service role)
                            └──► Supabase Edge Function send-push
                                         encrypts and sends web push (VAPID key)
```

The browser talks to Supabase directly with the publishable key. Every table has Row Level Security enabled, so the database itself decides what each user may read and write. Authenticated Worker operations verify the user's token. Two read-only URLs need no sign-in: short-lived file links and private calendar feed URLs; the latter are unguessable, revocable, and expose only event titles, times and locations. The Worker keeps only a hash of each calendar token and queries events through a restricted database function. It hands each push message to the `send-push` Edge Function, which alone holds the private VAPID key; the Worker CPU limit on Cloudflare's free plan is too small to encrypt for a whole choir. All secrets live only in Cloudflare Worker secrets, Supabase Edge Function secrets or GitHub repository secrets; the frontend contains only publishable configuration values.

## Quick start (local development)

```bash
npm install
cp .env.example .env.local   # fill in the required VITE_* values
npm run dev                  # Vite dev server (http://localhost:5173)
npm test                     # type‑check + Vitest (offline, no network)
```

The tests run offline. They mock `fetch`, the Supabase client and R2, so they need neither a network connection nor a real Supabase project.

## Deploying your own copy

**Starting a new choir?** Follow [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md): your choir
gets its own repository from the [korista-choir](https://github.com/TomHenning/korista-choir)
template, with its logo and settings, and upgrades through pull requests.

To deploy from a fork of this repository instead, the full guide is [docs/SETUP.md](docs/SETUP.md). In short:

1. Create a Supabase project and run the files in `supabase/migrations/` in order (step 3 of the guide).
2. Create a Cloudflare R2 bucket and deploy the Worker (steps 7–9).
3. Set the GitHub repository variables and secrets (step 10).
4. Run the CI workflow (or push to `main`). It builds the app and deploys it to Cloudflare Pages and the Worker.

The deploy itself is [`scripts/deploy.sh`](scripts/deploy.sh). Instead of deploying from a fork, a choir can keep a small
**installation repository** with only its logo, its settings and a workflow that runs Korista's deploy action
(`deploy/action.yml`) pinned to a release. This keeps the choir's own logo (usually not MIT‑licensed) and settings out of
this repository and lets the choir decide when to upgrade. See [docs/BRANDING.md](docs/BRANDING.md) and
[docs/RELEASES.md](docs/RELEASES.md).

The free tiers of Supabase and Cloudflare are usually enough for one choir.

## Configuration

### Build variables (`VITE_*`)

Set these as GitHub repository variables for the deployed build, or in `.env.local` for local development.

| Variable | Required | Description |
|----------|----------|-------------|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL (`https://<ref>.supabase.co`). |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes | Publishable Supabase key (starts with `sb_publishable_`). Never the secret key. |
| `VITE_FILES_API_URL` | Yes | URL of the Cloudflare Worker that serves files (no trailing slash). |
| `VITE_VAPID_PUBLIC_KEY` | Yes | Public VAPID key for web‑push. |
| `VITE_CHOIR_NAME` | No | Full choir name shown in the app and PWA. |
| `VITE_CHOIR_SHORT_NAME` | No | Short choir name for the PWA manifest. |
| `VITE_DEFAULT_LANGUAGE` | No | `nb` or `en`: the language for visitors whose browser asks for neither. Default `en`. |

### GitHub repository variables and secrets

Set these under **Settings → Secrets and variables → Actions**.

| Name | Kind | Required | Description |
|------|------|----------|-------------|
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Yes | Cloudflare account identifier. |
| `VITE_SUPABASE_URL` | Variable | Yes | As in the table above. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Variable | Yes | As in the table above. |
| `VITE_FILES_API_URL` | Variable | Yes | As in the table above. |
| `VITE_VAPID_PUBLIC_KEY` | Variable | Yes | As in the table above. |
| `APP_ORIGIN` | Variable | Yes | Origin of the deployed site, e.g. `https://<your-pages-project>.pages.dev` or a custom domain. |
| `VAPID_SUBJECT` | Variable | Yes | `mailto:` address used for VAPID (e.g. `mailto:admin@your-choir.org`). |
| `VITE_CHOIR_NAME` | Variable | No | As in the table above. |
| `VITE_CHOIR_SHORT_NAME` | Variable | No | As in the table above. |
| `VITE_DEFAULT_LANGUAGE` | Variable | No | As in the table above. |
| `PAGES_PROJECT` | Variable | No | Cloudflare Pages project name. If omitted, `korista` is used. |
| `CLOUDFLARE_API_TOKEN` | Secret | Yes | Cloudflare API token with *Pages Edit* and *Workers Scripts Edit* permissions. It may be a repository secret or a secret of the **production** environment. |
| `SUPABASE_ACCESS_TOKEN` | Secret | No | Supabase access token with only the `edge_functions_write` permission. If set, the deploy workflow deploys the send-push function. |

### Worker secrets (set with `wrangler secret put`)

| Name | Description |
|------|-------------|
| `SUPABASE_SECRET_KEY` | Supabase secret key (starts with `sb_secret_`). |
| `HOOK_SECRET` | Secret checked on the Supabase webhook that triggers push notifications. |
| `LINK_SECRET` | Secret for signing temporary file download links. |
| `PUSH_SECRET` | Secret shared with the send-push Edge Function, which sends web push. Random string of 32 or more characters. |

### Edge Function secrets (send-push, set in Supabase)

The function sends the web push messages; set these in Supabase under Edge Functions → Secrets.

| Name | Description |
|------|-------------|
| `PUSH_SECRET` | Same value as the Worker's `PUSH_SECRET`. |
| `VAPID_PRIVATE_KEY` | Private VAPID key for web push. |
| `VAPID_SUBJECT` | Same `mailto:` address as the Worker's `VAPID_SUBJECT`. |

The frontend never contains any secrets; all sensitive values live only as Worker secrets, Edge Function secrets or GitHub secrets.

## Adapting it for your choir

1. **Name variables** – Set `VITE_CHOIR_NAME` and `VITE_CHOIR_SHORT_NAME` (GitHub repository variables or `.env.local`) to show your choir's full and short names in the app and PWA manifest.
2. **Logo and icons** – The logo, the small mark next to page titles and the app icons are neutral defaults in `public/`. Replace them with files of the same names and sizes when you build; see [docs/BRANDING.md](docs/BRANDING.md).
3. **Voice parts** – Each choir sets its own in the app (**Mer → Stemmer**, admins only): add, rename, reorder or delete parts, or add a preset (TTBB, SSAA, SATB). Every part gets its own group for messages and practice files. New installations start with TTBB.
4. **Privacy statement** – `docs/personvern.md` is a privacy statement template in Norwegian. Fill in the placeholders and adapt it into a statement that fits your choir and jurisdiction.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on running tests, code style, localisation and pull‑request expectations, and for how Korista itself is built with AI agents.

## Licence

MIT – see the [LICENSE](LICENSE) file.

## Repository layout

```
src/                 the app (features, shared components, i18n, lib, types)
supabase/migrations/ SQL migrations (applied in filename order)
supabase/demo/       data and hourly reset for the public demo (docs/DEMO.md)
worker/              Cloudflare Worker (files, push, cron, account deletion)
test/                Vitest setup, component tests, database tests (PGlite)
public/              static assets, icons, security headers
deploy/              GitHub Action that installation repositories deploy with
docs/                setup guide, releases, privacy statement, design brief
```

## Commands

- `npm install` – install dependencies (no native builds).
- `npm run dev` – start the Vite development server.
- `npm test` – run the type check **and** Vitest; must pass before merging.
- `npm run typecheck` – run the TypeScript compiler over all configs.
- `npm run build` – create a production build for deployment.
