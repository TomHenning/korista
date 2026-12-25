# Changelog

Every Korista release, newest first. Each section becomes the release note on GitHub
(docs/RELEASES.md): **Upgrade steps** says what an installation must do before it deploys.

## 1.1.0

### Upgrade steps

Before deploying, run `supabase/migrations/0002_calendar_subscriptions.sql` in the Supabase SQL
editor. No steps are needed after deployment.

### New

- Members can subscribe to a private iCalendar feed from their profile and add it to a mobile
  calendar app. New, changed and cancelled events sync when that app refreshes the subscription.
  The feed contains event details only, never attendance or member information. Members can
  rotate or revoke the subscription link.
- Subscribing takes one tap: **Subscribe in calendar app** (`webcal://`), **Add to Google
  Calendar** or **Add to Outlook**, with a copy button for the HTTPS URL as a fallback.
- The feed carries the choir's name and asks calendar apps to refresh every hour. Each app
  still refreshes on its own schedule; Google Calendar can take up to a day.

## 1.0.0

The first public release of Korista: a self-hosted, installable web app for choirs, built
for Ila Blandamannskor in Trondheim. Try it at [korista-choir.pages.dev](https://korista-choir.pages.dev),
and start your own choir's installation with docs/GETTING-STARTED.md.

### Upgrade steps

The first release. A new installation runs every file in `supabase/migrations/` in order in
the Supabase SQL editor, then deploys (docs/GETTING-STARTED.md).

### What Korista does

- **Calendar and attendance:** rehearsals, concerts and other events, with a push reminder
  when the event is less than a day away. Members answer «Kommer», «Kommer ikke» or
  «Kanskje» with an optional comment. Everyone sees the answers counted per voice part, never
  who answered what; editors see names when they record attendance and get an attendance
  report.
- **Repertoire and practice lists:** songs with PDF scores, rehearsal tracks with A–B loop,
  lyrics where each voice part's lines have their own colour and lines for someone else, such as
  a soloist or the audience, show in italics after their name, and lyrics files, which open with
  the scores. A practice
  list («Øveliste») holds the songs the choir is working on; the current one is on the home
  page and opens the repertoire page. Rehearsals name a practice list, concerts a setlist.
- **Notes:** personal notes on scores and lyrics, shared with a group or, by editors, with
  the whole choir.
- **Setlists:** concert programmes with songs, intervals and headings, linked to events, with
  a large-type programme view that keeps the screen on and prints cleanly.
- **Messages and polls:** messages to the whole choir and to groups, posts from the choir
  itself, unread badges, polls with one or several choices, and push notifications in each
  member's language.
- **Members:** sign-up with an invitation code and approval by an admin, roles (member,
  editor, admin), voice parts and groups, profile pictures (uploaded, or copied from the
  Google account on request), and account deletion by the member.
- **Editing in bulk:** editors can select several songs and move them to another tab or add
  them to a practice list, or several events and change their type, turn attendance on or off,
  or delete them.
- **An app on the phone:** installable from the browser with a guide for iPhone and Android,
  scores and audio available offline, an update prompt, light and dark mode, Norwegian
  Bokmål and English, following the browser's language with a switch on the login page.
- **For each choir:** its own name, logo, colours and default language, deployed from its own
  repository with Korista's deploy action, with a nightly backup of the database to R2. Push
  notifications are encrypted and sent by a Supabase Edge Function that the deploy action
  deploys too, so a large choir stays within the Worker's free CPU limit.

### Security and privacy

- **In the database:** every permission is enforced with Row Level Security, and functions
  that need a signed-in member are closed to visitors. The files Worker checks the user's
  token on every file, push and account request.
- **Attendance:** members never see who answered what. A voice part is shown on its own only
  when it has at least three members besides the member looking; smaller parts are pooled.
- **Files:** served through signed links that expire after 12 hours; a song's files can only
  point into that song's own folder, and uploads over the size limit are refused before they
  are read.
- **Profile pictures:** scaled down in the browser, which also drops their location data;
  the Worker accepts only JPEG, PNG and WebP up to 200 KB, judged by their bytes, and shows
  them only to members who may see the profile. They go with the account when it is deleted.
- **On shared devices:** signing out always removes the session and the cached data, also
  without a network.
- **In the browser:** a strict content security policy that allows only the installation's
  own Supabase project and files Worker; CSV exports guard every kind of spreadsheet formula.
- **Supply chain:** dependencies' install scripts never run, and Dependabot merges only type
  definitions on its own; every other update is reviewed by a person.
- **The public demo:** its shared logins wait for a Cloudflare Turnstile check, and the hourly
  reset ends old sessions (docs/DEMO.md).

See docs/personvern.md for what is stored about members and why.

### How it was made

Korista was written by AI agents, steered and reviewed by its maintainer. Claude (Anthropic)
led the work: it planned, split it into tasks, wrote most of the code and reviewed every
change. Smaller tasks went to free models through a swarm of workers: NVIDIA NIM, Gemini
(Google), OpenRouter and Cloudflare Workers AI, with Claude Haiku as a worker too. See
"How Korista is built" in CONTRIBUTING.md.
