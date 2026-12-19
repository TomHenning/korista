# Releases and upgrades

Korista is released as numbered versions. Each choir runs its own installation and decides
when to move to a new version: automatically through a Dependabot pull request, or by hand.

## Version numbers

Versions follow [Semantic Versioning](https://semver.org): `MAJOR.MINOR.PATCH`.

- **PATCH** (1.0.0 → 1.0.1): bug fixes. Nothing to do but deploy.
- **MINOR** (1.0.1 → 1.1.0): new features. May need a database migration.
- **MAJOR** (1.x → 2.0.0): a change an installation must act on, such as a renamed setting.

The version lives in `package.json` and is shown in the app under **Mer → Appversjon**.

## Making a release

A release is one commit; CI does the rest.

1. Set the version: `npm version 1.1.0 --no-git-tag-version`.
2. Add a `## 1.1.0` section at the top of `CHANGELOG.md` with **Upgrade steps** (even when
   it only says "No database changes. Deploy as usual.") and **New**.
3. Commit `Release 1.1.0` and push to `main`.

When the tests and the scan pass, the `release` job in `.github/workflows/ci.yml` tags the
commit `v1.1.0` and publishes a GitHub release: the CHANGELOG section, then GitHub's list of
changes. Installations' Dependabot then proposes the upgrade. `test/changelog.test.ts` fails
if the CHANGELOG does not start with the version in `package.json`.

## Database migrations

Migrations are never run by the deploy. They are run by hand in the Supabase SQL editor.

Each change is a new numbered file in `supabase/migrations/`: `0002_…`, `0003_…` and so on. A
file that has been released is never edited, since it has already run on the choirs'
databases. A new installation runs every file in order; an upgrade runs the files that are new
since the version it had, and the release note lists them.

A migration must work with both the old and the new app, so it can be run **before** the
new version is deployed:

- Add tables, columns (nullable or with a default), functions and policies freely.
- To remove, rename or tighten something the old app still relies on, do it in a later file
  that is run **after** the deploy, or in a later release once nothing uses it. The release
  note says which files come after the deploy.

## Upgrading an installation

An installation repository deploys with Korista's composite action, pinned to a commit:

```yaml
- uses: TomHenning/korista/deploy@<commit sha> # v1.0.0
```

Dependabot (`package-ecosystem: github-actions`) opens a pull request when a new release
is out. To upgrade:

1. Read the release note's **Upgrade steps**.
2. Run the listed migration files in Supabase, in order, each with **Run** in the SQL editor
   (or `npx supabase db push` with the CLI). Run the ones marked *after the deploy* after step 3.
3. Merge the pull request. The deploy runs Korista's tests on the new version, then deploys.

To upgrade by hand, change the sha and the comment yourself. To go back, revert the merge;
migrations stay, which is why they must work with the old app too.

While Korista is a private repository, it must allow access from your other repositories
(Settings → Actions → General → Access).
