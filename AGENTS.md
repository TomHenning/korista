# Rules for everyone who changes this code

These rules apply to every contributor: people, Claude, Copilot, Gemini, Codex and the
models in the ai-swarm. Read them before writing code. A change that breaks one of them
is not finished, even if the tests pass.

## House rules

1. **Keep it simple.** Write the simplest code that does the job without losing a
   feature. Prefer plain, readable code over clever code. No duplicated logic, no
   speculative options, no dead code. A function or file that grows hard to follow
   should be split.
2. **Code explains itself.** Use clear names. Comment only *why* something is done
   when the code cannot say it; never restate what the next line does.
3. **Never weaken security.** Every permission is enforced in the database (Row Level
   Security, `SECURITY DEFINER` functions that check the caller), not only by hiding a
   button. Never put secrets, the Supabase secret key or `.env` contents in code, logs,
   tests or commits. Treat user input as untrusted (escape HTML, CSV formulas, URLs).
4. **Never weaken tests to make a change pass.** When a test fails, fix the code
   first. Change a test only when the behaviour it checks was deliberately changed,
   and then keep checking at least as much as before. Never skip, delete or loosen a
   test to get green. New behaviour gets a test, including the bug it fixes.
5. **English in code, Norwegian only where users read it.** Identifiers, comments,
   SQL, test data, commit messages and docs for developers are in English. Text shown
   in the app goes through i18next with both `nb` and `en`.
6. **Personal data stays private.** Show members only what they need. Attendance is
   shown per voice part, not per person (editors see names only when recording
   attendance). Do not add new places that show one member's data to others.

## Conventions

- **Stack is fixed:** Vite, React 19, TypeScript strict, React Router 7, plain CSS
  modules, i18next, Supabase, Cloudflare Pages/Worker/R2. Add no frameworks or UI
  libraries.
- **Look and layout:** follow `docs/DESIGN-SYSTEM.md`. Use the components in
  `src/components` and the tokens in `src/styles/global.css`; no inline styles, no raw
  colours. Check pages at 390 px and 1280 px, light and dark.
- **Accessibility:** every control has a visible label or an `aria-label`; touch
  targets are at least 44 px; state is announced (`aria-pressed`, `aria-current`).
- **i18n:** one namespace per feature in `src/i18n/locales/{nb,en}/`. Keys are nested
  objects; no dots inside a key. `src/i18n/keysUsed.test.ts` fails on missing keys.
- **Database:** each change is a new numbered file in `supabase/migrations/` with the
  next free number and a short English name, such as `0002_attendance_notes.sql`. Never
  edit a file that is in a release: it has already run on the choirs' databases. A new installation
  runs every file in order, an upgrade runs the new ones, and `test/db/` builds its database
  the same way, so the tests cover the upgrade too. A file must not break the app of the
  previous release; a change that would (dropping or tightening what it uses) goes in its own
  file that is run after the deploy (docs/RELEASES.md). Test policies and functions in
  `test/db/` (PGlite).
- **Tests:** `npm test` runs the type check and all tests and must pass before a
  commit. Tests use Testing Library queries by role and name, as a user would.
- **Commits:** credit AI help by provider, not model, with a `Co-Authored-By` line
  (for example `Claude <noreply@anthropic.com>`).

## Where to look

- `docs/DESIGN.md`: what the app does. `docs/DESIGN-SYSTEM.md`: how it looks.
- `docs/GETTING-STARTED.md`: a new choir's installation. `docs/SETUP.md`: the full setup
  reference. `docs/RELEASES.md`: versions and upgrades. `docs/DEMO.md`: the public demo.
  `docs/personvern.md`: privacy.
