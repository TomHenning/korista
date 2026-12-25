# Korista: choir app (project brief)

A web app (installable PWA) for choirs: calendar with attendance,
set lists, repertoire with scores (PDF), audio rehearsal tracks and lyrics, personal and shared
notes on scores, group messages with push notifications, polls, member sign-up.
The user interface is in Norwegian Bokmål (default) with English as an option. Code, comments,
identifiers and commit messages are in English.

## Stack (fixed: do not add other frameworks)
- Vite + React 19 + TypeScript (strict) + React Router 7 (library mode, `createBrowserRouter`).
- Plain CSS: `src/styles/global.css` with CSS variables, plus one `*.module.css` per component
  where needed. No Tailwind, no UI library. Mobile first, works from 360 px wide; light and dark
  via `prefers-color-scheme`.
- i18next + react-i18next. One namespace per feature (see i18n below).
- Supabase (`@supabase/supabase-js` v2): Postgres with Row Level Security, Auth, Realtime.
- Files (PDF scores, audio) in Cloudflare R2, served only through our Cloudflare Worker in
  `worker/`. The Worker also serves private read-only calendar feeds, sends web push
  (`@pushforge/builder`) and runs daily cron jobs.
- Hosting: Cloudflare Pages (static build of the app) and Cloudflare Workers.
- PWA: `vite-plugin-pwa` (generateSW). PDF rendering: `pdfjs-dist`. JWT verification in the
  Worker: `jose`.
- Tests: Vitest + jsdom + @testing-library/react + @testing-library/user-event. Database tests:
  `@electric-sql/pglite` (Postgres in WASM) with a small Supabase stub (see Database tests).

## Commands
- `npm test` = `npm run typecheck && vitest run`. It must pass after every task.
- `npm run typecheck` = `tsc -p tsconfig.app.json --noEmit --pretty false && tsc -p tsconfig.worker.json --noEmit --pretty false`.
- Tests run offline and must never call the network: mock `fetch`, the Supabase client and R2.
- No `postinstall` or other install scripts. Do not add packages that need native builds.

## Repository layout
```
index.html, vite.config.ts, vitest.config.ts, tsconfig*.json, package.json, .env.example
public/                      icons, _headers (security headers for Cloudflare Pages)
src/main.tsx                 mounts <App/>, imports i18n and global.css
src/App.tsx                  <RouterProvider router={router}/> inside <AuthProvider>
src/routes.tsx               the router: guards, layout, and the routes of every feature
src/features/<f>/routes.tsx  `export const routes: RouteObject[]` for that feature (lazy pages)
src/styles/global.css        CSS variables, base styles
src/components/              shared UI (see Shared UI)
src/i18n/index.ts            i18next setup, loads src/i18n/locales/{nb,en}/*.json via import.meta.glob
src/i18n/locales/nb/<ns>.json, src/i18n/locales/en/<ns>.json
src/lib/supabase.ts          the one Supabase client
src/lib/auth.tsx             AuthProvider, useAuth()
src/lib/files.ts             client for the files Worker
src/lib/format.ts            date/time helpers (Intl, Europe/Oslo, current language)
src/types/db.ts              TypeScript types for every table (hand-written, match the SQL)
src/features/<feature>/      pages, components, api.ts, tests for one feature
supabase/migrations/NNNN_name.sql   SQL migrations, applied in file name order
test/db/harness.ts           PGlite + Supabase stub for database tests
test/db/*.test.ts            RLS and SQL function tests
worker/src/*.ts              Cloudflare Worker (files, push, cron, account deletion)
worker/test/*.test.ts        Worker tests (fake R2 bucket, mocked fetch)
wrangler.toml                Worker config (R2 binding FILES, cron triggers, vars)
docs/                        this brief, setup guide, privacy statement
```

## Conventions
- Each feature talks to Supabase only through its own `src/features/<feature>/api.ts`: small
  async functions returning typed data from `src/types/db.ts`, throwing `Error` on failure.
  Components never call `supabase` directly. Component tests mock the feature's `api.ts` with
  `vi.mock`.
- Pages are default exports in `src/features/<feature>/<Name>Page.tsx`, lazy-loaded (`lazy: () =>
  import(...)` or `React.lazy`) from that feature's own `routes.tsx`. `src/routes.tsx` only
  combines the feature route arrays, so a feature task never edits `src/routes.tsx`.
- Paths: /login, /join, / (home), /songs, /songs/new, /songs/:id, /songs/:id/edit,
  /songs/:id/lyrics, /songs/:id/scores/:fileId, /calendar, /calendar/new, /calendar/:id,
  /calendar/:id/edit, /calendar/report, /setlists/:id, /setlists/:id/edit, /messages,
  /messages/:groupId, /polls, /polls/new, /polls/:id, /more, /profile, /admin/members,
  /admin/codes, /admin/groups.
- Tests for the Worker start with the comment `// @vitest-environment node`; database tests too.
- Every user-visible string goes through `t()`. Write Norwegian Bokmål text in `nb` files and
  English in `en` files, with the same keys. Use correct Norwegian (æ, ø, å). Choir words:
  øvelse (rehearsal), konsert, repertoar, noter (scores), lydfiler/øvefiler (audio tracks),
  sangtekst (lyrics), stemme (voice part), fremmøte (attendance), program/settliste (set list),
  melding, avstemning (poll), medlem, administrator, invitasjonskode.
- Dates and times: `src/lib/format.ts` with `Intl`, time zone Europe/Oslo, 24-hour clock.
- Accessibility: labels on every input, buttons are `<button>`, visible focus, images have alt.
- Keep files under ~300 lines; split components rather than growing one file.
- Never put secrets in the frontend. The frontend only knows `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_FILES_API_URL`.

## i18n
`src/i18n/index.ts` loads every `src/i18n/locales/<lng>/<ns>.json` with
`import.meta.glob(..., { eager: true })`, default language `nb`, fallback `nb`, supported
`['nb','en']`, language stored in localStorage key `lang`. Namespaces: `common` (shared words,
nav, errors), and one per feature: `auth`, `admin`, `songs`, `scores`, `lyrics`, `audio`,
`calendar`, `setlists`, `messages`, `polls`, `profile`, `home`. A feature task owns only its
namespace files. Components use `useTranslation('<ns>')`.

## Shared UI (`src/components/`)
`Page` (header with title, optional back link and actions, scrollable body), `Button`
(variants primary/secondary/danger, `busy` state), `Field` (label + input/textarea/select +
error text), `List`/`ListItem` (link or button rows), `Tabs`, `Badge` (red dot or count),
`Dialog` (accessible modal), `Spinner`, `EmptyState`, `ErrorMessage`, `BottomNav` (Hjem,
Repertoar, Kalender, Meldinger, Mer; Meldinger shows a Badge with the unread count).
Use these instead of new one-off widgets.

## Users, roles and groups
- Every person logs in with Supabase Auth: Google, Microsoft (Azure provider, tenant `common`),
  or e-mail magic link. (Facebook and Apple may be added later: keep login buttons data-driven.)
- `profiles.status`: `pending` (signed up, not yet a member), `active`, `inactive` (on leave or
  left: can log in but sees nothing but their own profile). Only `active` members see choir data.
- Joining: after first login a `pending` user either enters an invitation code (becomes `active`
  immediately, with the code's voice part and role), or asks for approval (an admin approves and
  sets the voice part). Members can change their own voice part on the profile page; only admins
  change role and status.
- `profiles.role`: `member`, `editor` (conductor, section leaders: manage songs, files, events,
  set lists, attendance, polls), `admin` (everything, including members and invitation codes).
- Voice parts: `T1` (1. tenor), `T2` (2. tenor), `B1` (1. bass), `B2` (2. bass), or null.
- Groups (for messages, shared score notes, polls, audio visibility): kinds `all` (every active member),
  `admins` (role admin), `voice` (members with that voice part), `custom` (members listed in
  `group_members`, e.g. "Styret"). Seeded groups: Alle, Administratorer, 1. tenor, 2. tenor,
  1. bass, 2. bass.

## Database (Supabase Postgres)
All tables in `public`, RLS enabled on every table, no access for `anon`. Primary keys `uuid`
default `gen_random_uuid()` unless stated; timestamps `timestamptz default now()`.

Tables (columns beyond id/created_at):
- `profiles` (id uuid = auth.users.id): full_name text, email text, phone text null,
  voice_part text null check in (T1,T2,B1,B2), role text default 'member' check in
  (member,editor,admin), status text default 'pending' check in (pending,active,inactive),
  locale text default 'nb', approval_requested_at timestamptz null.
- `groups`: slug text unique, name_nb text, name_en text, kind text check in
  (all,admins,voice,custom), voice_part text null.
- `group_members` (group_id, user_id) primary key both; only for kind custom.
- `invite_codes`: code text unique (8+ chars, uppercase letters and digits), voice_part null,
  role text default 'member', expires_at timestamptz null, max_uses int null, uses int default 0,
  created_by uuid.
- `songs`: title, composer null, arranger null, language null, status text check in
  (active,upcoming,archive) default 'upcoming', lyrics text null (markdown), notes text null
  (editor remarks shown to all), updated_at.
- `song_files`: song_id, kind text check in (score,audio,other), voice_part null (audio for one
  part; null = everyone), r2_key text unique, filename, mime, size_bytes bigint, uploaded_by.
- `score_annotations`: file_id (song_files, kind score), page int, author_id, group_id null
  (null = private, else shared with that group), data jsonb (shapes, see Scores), updated_at.
  Unique (file_id, page, author_id, group_id) with NULLS NOT DISTINCT.
- `events`: title, kind text check in (rehearsal,concert,other), starts_at, ends_at null,
  location null, description null, attendance_enabled bool default true, setlist_id null;
  calendar sequence and update timestamp track feed changes.
- Calendar subscriptions: a member can issue, rotate or revoke one secret feed URL. Only its
  SHA-256 hash is stored. The public Worker feed contains event title, UTC times and location
  only; event updates increment sequence numbers and deletes become cancellation tombstones.
- `setlists`: name, notes null, archived, is_current (at most one; the repertoire opens it); `setlist_items`: setlist_id, song_id, position int, note null.
- `attendance` (event_id, user_id) primary key: response text null check in (yes,no,maybe),
  comment null, present bool null (recorded by an editor), updated_at.
- `messages`: group_id, author_id, body text (1-4000 chars), parent_id null (comment on a
  message), created_at, edited_at null.
- `message_reads` (user_id, group_id) primary key: last_read_at timestamptz.
- `push_subscriptions`: user_id, endpoint text unique, p256dh, auth, user_agent null.
- `polls`: group_id, question, multiple bool default false, closes_at null, created_by;
  `poll_options`: poll_id, label, position; `poll_votes` (poll_id, option_id, user_id) primary key
  (option_id, user_id).

SQL helper functions (security definer, `set search_path = public`, stable):
`is_active()` current user is active; `is_editor()` active and role editor or admin;
`is_admin()` active and role admin; `in_group(g uuid)` current user is an active member of the
group by its kind rules; `unread_counts()` returns (group_id, unread int) for the current user;
`join_with_code(code text)` validates and uses a code, activates the caller;
`request_approval()` sets approval_requested_at; `approve_member(user_id, voice_part, role)`
admin only. A trigger on `auth.users` insert creates the `profiles` row (status pending, name and
email from the auth metadata).

RLS rules (the important part: tests must prove them):
- Pending/inactive users: read and update only their own profile (not role, status or
  voice_part); call join_with_code/request_approval. Nothing else.
- Active members: read profiles of active members, groups, songs, song_files (audio with a
  voice_part only if it is theirs, or they are editors), events, setlists, attendance; write
  their own attendance response and comment (not `present`); messages and polls only in groups
  they are in (read and post); their own message_reads, push_subscriptions, poll votes (only
  while the poll is open).
- Annotations: read own, and shared ones in groups the user is in; write own only.
- Editors: write songs, song_files, events, setlists, setlist_items, attendance.present, polls.
- Admins: everything above plus profiles (role, status, voice_part), groups, group_members,
  invite_codes.
- Realtime: `messages` is in publication `supabase_realtime` (RLS applies).

## Database tests
`test/db/harness.ts` starts PGlite, creates a minimal Supabase stub (roles `anon`,
`authenticated`, `service_role` (bypassrls); schema `auth` with table `auth.users (id uuid
primary key, email text, raw_user_meta_data jsonb, created_at timestamptz)`; functions
`auth.uid()` reading `current_setting('request.jwt.claim.sub', true)` and `auth.role()`;
publication `supabase_realtime`), applies `supabase/migrations/*.sql` in order and exports
helpers: `createDb()`, `addUser(db, {email, name})` returns the id, `asUser(db, id, fn)` runs
`fn` inside a transaction with `set local role authenticated` and the claim set, `asService`.
Every migration task adds tests in `test/db/` that prove its RLS rules both ways (allowed and
denied).

## Files Worker (`worker/`)
Routes (except /hooks/* and `/calendar-feed/:token.ics` need
`Authorization: Bearer <Supabase access token>`; the Worker
verifies it with `jose` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, issuer
`${SUPABASE_URL}/auth/v1`, audience `authenticated`):
- `POST /files` (multipart: song_id, kind, voice_part?, file): editor only (checked by calling
  Supabase RPC `is_editor` with the user's token), max 50 MB, stores in R2 under
  `songs/<song_id>/<uuid>-<safe filename>`, inserts the `song_files` row with the user's token
  (so RLS applies), returns the row.
- `POST /files/:id/link`: looks up the `song_files` row with the user's token (RLS decides
  access) and returns `{ "url": "<worker>/files/<id>?exp=<unix>&sig=<hex>" }`, valid 12 hours,
  where sig = HMAC-SHA256(LINK_SECRET, "<id>.<exp>"). Audio elements and pdf.js cannot send an
  Authorization header, so the app always opens files through such a link.
- `GET /files/:id?exp=..&sig=..`: checks the signature and expiry (constant-time compare; no
  token needed), streams the R2 object with Content-Type, Content-Length, `Accept-Ranges` and HTTP Range support
  (206) for audio seeking, `Cache-Control: private, max-age=86400`.
- `DELETE /files/:id`: editor only; deletes the row and the object.
- `GET /calendar-feed/status`, `POST /calendar-feed`, `DELETE /calendar-feed`: authenticated
  subscription status, token rotation and revocation. A new 256-bit token is returned only once;
  the Worker stores its SHA-256 hash using an owner-checked database function.
- `GET /calendar-feed/:token.ics`: no sign-in; hashes the token, checks that it belongs to an
  active member, then uses a service-only database function to return minimal event fields.
  Responses are uncacheable and suppress referrers. Event UIDs remain stable, updates include
  `SEQUENCE`/`LAST-MODIFIED`, and deletions are sent as `STATUS:CANCELLED`. Timestamps are UTC,
  which calendar clients display in their local time zone. The feed is named after the choir
  (`CHOIR_NAME`, set from `VITE_CHOIR_NAME` at deploy) and asks clients to refresh hourly; the
  client still decides when to fetch. The profile page offers the URL as a `webcal://` link and
  as Google Calendar and Outlook add-by-URL links, with a copy button as the fallback.
- `POST /hooks/message` (header `x-hook-secret` = HOOK_SECRET; called by a Supabase database
  webhook on messages insert): sends web push to members of the message's group except the
  author, removes subscriptions that return 404/410.
- Push sending goes through the Supabase Edge Function `supabase/functions/send-push/`:
  encrypting a web push message takes about 1 ms of CPU per device, and a free Cloudflare
  Worker may use only 10 ms per request, too little for a message to the whole choir. The
  Worker decides who gets which message and calls `send-push` with `PUSH_SECRET`; the
  function (2 s of CPU) holds the VAPID private key, encrypts and sends.
- `POST /account/delete`: deletes the caller's auth user with the Supabase admin API (secret key).
- Cron (daily 06:00 UTC): event reminders (push for events in the next 24 h), a JSON backup of
  every table to R2 `backups/YYYY-MM-DD.json` (keep 30), which also keeps the free Supabase
  project active.
- CORS: only the app origin (`APP_ORIGIN`). Secrets come from Worker secrets: SUPABASE_SECRET_KEY,
  HOOK_SECRET, LINK_SECRET, PUSH_SECRET; vars: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, APP_ORIGIN,
  VAPID_PUBLIC_KEY, VAPID_SUBJECT.

## Scores, lyrics, audio
- Score viewer: pdfjs-dist renders one page at a time to a canvas, fit to width, pinch/zoom
  buttons, swipe or buttons for pages, keeps the page in the URL (`?page=3`).
- Score annotations: an SVG overlay with coordinates normalized 0..1 to the page. Shapes in
  `data`: `{"shapes":[{"t":"pen","c":"#d00","w":0.004,"p":[[x,y],...]},
  {"t":"hl","c":"#ff0","x":..,"y":..,"wd":..,"h":..},{"t":"text","c":"#00d","x":..,"y":..,"s":"..."}]}`.
  Tools: pen, highlighter, text, eraser, undo. Layer picker: "Mine notater" (private) or share
  with a group the user is in; toggles to show/hide shared layers by group.
- Lyrics: markdown rendered safely (no raw HTML), with voice tags `[text]{T1+B}` coloured per
  voice part; members can highlight their own part.
- Audio: per song, the user's own voice part first, then "Alle", then other parts (if visible).
  HTML audio element with play/pause, seek, speed 0.5-1.5, A-B loop, Media Session metadata.
- Offline: the service worker caches the app shell, and `GET /files/*` with CacheFirst (max 40
  entries, 30 days, cache key = URL without the query string, so a new signed link still hits the
  cache), so recently opened scores and audio work offline. Supabase GET requests use
  NetworkFirst (3 s timeout) so the last seen lists work offline. Mutations need a connection.

## Notifications and badges
Web push via the Worker; the service worker shows the notification and opens the right page on
click. Unread counts from `unread_counts()`: red Badge on the Meldinger tab and per group, and
`navigator.setAppBadge(total)` where supported. On iPhone push needs the app added to the home
screen (iOS 16.4+): the profile page explains this.

## Security
RLS on every table, default deny. Authenticated Worker operations verify the member's token;
the calendar feed checks its private bearer URL against a stored token hash. Security headers in
`public/_headers`: CSP (self, the Supabase URL, the files Worker URL; no inline scripts),
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy`. GDPR: data in the EU (Supabase region eu-north-1 Stockholm or eu-central-1),
members can see and delete their data, a privacy statement in Norwegian (`docs/personvern.md`).
