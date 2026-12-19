# Contributing

Thank you for considering a contribution to Korista! This project follows a strict set of guidelines to keep the codebase consistent, secure, and well‑tested.

## How Korista is built

Korista is written by one maintainer working with AI coding agents. You can see this in the
commit trailers (`Co-Authored-By: Claude …`, `NVIDIA NIM …`, `Gemini …`) and in
[AGENTS.md](AGENTS.md).

- **A person decides.** The maintainer chooses what gets built, tries every change in the
  running app, and approves each push, release and database migration.
- **A lead agent plans and reviews.** Claude Code splits a feature into small tasks, writes
  the harder parts itself and reviews everything the other models write.
- **Smaller models do the small tasks.** Well-defined tasks, such as a translation file, an
  API function or a test, go to a swarm of smaller models, each working in its own git
  worktree. A task is merged only when the tests pass and the lead approves it. When a task
  fails, the lead does it instead.
- **The same rules for everyone.** [AGENTS.md](AGENTS.md) holds the house rules for people
  and models alike: simple code, permissions enforced in the database, tests never weakened
  to get green, and personal data kept private.
- **Safeguards that do not depend on who wrote the code.** More than 1000 tests, including
  database tests of the access rules, run on every push, together with a dependency scan.
  CI never changes a database: migrations are applied by hand. The swarm never sees
  secrets, `.env` files or member data.

Contributions are welcome whether you write them with AI help or without, on the same
terms: you are responsible for what you submit, and it must follow AGENTS.md.

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in the required VITE_* values
npm run dev                  # start the development server
```

## Running tests

- `npm test` runs the TypeScript type check **and** Vitest.  
- All tests must pass before a pull request can be merged.  
- Tests run offline; they mock `fetch`, the Supabase client and Cloudflare R2.  
- Database tests use PGlite and a small Supabase stub; they never contact a real database.

## Code style

- **TypeScript**: `strict` mode is enabled throughout the project.  
- **CSS**: Use CSS modules (`*.module.css`) and the theme variables defined in `src/styles/global.css`. No UI libraries or Tailwind are allowed.  
- **Internationalisation**: Every user‑visible string must be accessed through `t()` with keys present in both `src/i18n/locales/nb` and `src/i18n/locales/en`.  
- **Supabase access**: Components must never call Supabase directly. All data fetching should go through the feature’s `api.ts` file.  
- **Migrations**: Database migrations are append‑only. Add a new numbered file (`NNNN_name.sql`) in `supabase/migrations/`; never edit an already‑applied migration.  

## Pull request expectations

1. **Small, focused PRs** – each PR should address a single concern (bug fix, new feature, refactor, etc.).  
2. **Description** – include a clear description of what changed and why.  
3. **Tests** – add unit/component tests for new functionality; update existing tests if behavior changes.  
4. **Internationalisation** – UI changes must have translations in both Norwegian Bokmål and English.  
5. **No secrets** – never commit API keys, JWTs, or any other secret values.  

## Review process

Maintainers will review the code for correctness, style compliance, test coverage, and security considerations. Feedback may be requested before merging.

Thank you for helping make this project better!
