# Design system

Korista looks calm and modern, in the style of Linear and Notion: warm grey
background, white cards with hairline borders, one brand colour used sparingly,
small muted section headings, and no decoration that carries no information.

This file is the rulebook for every page. `docs/DESIGN.md` describes *what* the
app does; this file describes *how it looks*. When in doubt, copy one of the
model pages (see the end of this file).

## The rules

1. **Never write raw colours, sizes or shadows.** Use the tokens in
   `src/styles/global.css` (`var(--text-muted)`, `var(--space-3)`, …). Raw
   values break dark mode and the choir's brand colour.
2. **No inline `style={{…}}`.** Put styles in a CSS module next to the page
   (`FooPage.module.css`) and use tokens there.
3. **Build pages from the shared components** in `src/components` (import from
   `'../../components'`). Do not restyle `<button>`, `<input>` or `<ul>` by hand.
4. **A page is `Page` → a stack of `Section`s → `Card`s or `List`s.**
5. **One brand-coloured action per screen.** Everything else is `secondary`,
   `ghost` or a plain link.
6. **Headings:** the page title is the only `h1` (from `Page`). Sections use
   `Section title`, which renders a small muted `h2`. Do not add large headings
   inside content.
7. **Status is a `Pill`, an action is a `Button`.** Never make a coloured
   `span` look like a button or a button look like a label.
8. **Text colours:** `--text` for content, `--text-muted` for metadata (times,
   places, counts), `--text-subtle` for hints and placeholders. Every text colour
   reaches 4.5:1 on the backgrounds it is used on, in both themes;
   `test/contrast.test.ts` checks the token pairs, so a new pair goes in there.
9. **Everything must work in light and dark mode, at 390 px wide and at
   1280 px.** Long titles wrap; they never push actions off screen.

## Tokens (src/styles/global.css)

| Group | Tokens | Use |
|---|---|---|
| Brand | `--brand`, `--brand-text`, `--brand-soft`, `--brand-soft-strong` | Main action, active nav, highlights. `--brand-text` is the text colour *on* `--brand`. Soft variants for tinted backgrounds. |
| Surfaces | `--bg`, `--surface`, `--surface-sunken`, `--surface-hover` | Page background, cards, inset areas (tabs, tiles), row hover. |
| Lines | `--border`, `--border-strong` | Hairlines between rows; input and secondary button borders. |
| Text | `--text`, `--text-muted`, `--text-subtle` | See rule 8. |
| Semantic | `--success`, `--danger`, `--warning` and their `-soft`; `--danger-text` | Answer states, errors, notices. Text in the strong colour on the soft background. `--danger-text` is the text colour *on* `--danger`. |
| Type | `--text-xs` 12 · `--text-sm` 13 · `--text-md` 15 · `--text-lg` 17 · `--text-xl` 22 · `--text-2xl` 28; `--weight-medium`, `--weight-semibold` | Body text is `--text-md`. Metadata `--text-sm`. |
| Space | `--space-1` 4 · `--space-2` 8 · `--space-3` 12 · `--space-4` 16 · `--space-5` 24 · `--space-6` 32 · `--space-7` 48 | Margins, paddings and gaps. |
| Shape | `--radius-sm` 6 · `--radius` 10 · `--radius-lg` 14 · `--radius-full`; `--shadow-sm`, `--shadow`, `--shadow-lg` | Cards use `--radius-lg`, controls `--radius`. |
| Motion | `--duration`, `--ease` | Hover and focus transitions only. |
| Layout | `--control-height` (40, 44 on touch), `--header-height`, `--nav-height`, `--sidebar-width` | Rarely needed in pages. |

The brand colour comes from `VITE_BRAND_COLOR` (and `VITE_BRAND_COLOR_DARK` for
dark mode) at build time; `src/config.ts` picks a readable `--brand-text`.
Never hard-code a choir's colour.

Old names (`--primary`, `--muted`, `--color-border`, `--color-text-muted`, …)
still work as aliases but must not be used in new code.

## Components

| Component | Use | Notes |
|---|---|---|
| `Page` | Every page inside the app | `title`, `backTo`, `actions`, `width`: `narrow` (forms), `normal` (lists, default), `wide` (tables), `fill` (chat: content fills the height). Put **at most one** link in `actions` on phone-width pages: it renders as a small brand button. More actions go in a toolbar under the header (see Calendar). |
| `CenterCard` | Pages outside the shell (login, join) | Shows the choir mark and name; children go in a centred card. |
| `Section` | A titled block of a page | `title`, optional `action` (a "Se alle" link). Pages are a stack of these. |
| `Card` | A surface for grouped content | `padded={false}` when it holds a table. Empty states go inside a `Card`. |
| `List` / `ListItem` | Any list of things you can open | Already a card with hairlines; do not wrap it in `Card`. `start` (e.g. `DateTile`), `title`, `subtitle` (muted metadata joined with ` · `), `end` (a `Pill`, `Badge` or icon). |
| `Button` | Actions | `variant`: `primary` (one per screen), `secondary`, `ghost`, `danger`; `size="sm"` in cards and toolbars; `block` for full width (forms in `CenterCard`); `busy` while saving (never write "Lagrer…" yourself). |
| `Field` | Text, select and textarea inputs with a label | Carries its own bottom margin, so do not add gaps between fields. The label is enough: no placeholder that repeats it. |
| `Choice` | Pick one of a few options in place | Kommer / Kommer ikke, language. `tone` positive/negative/neutral. |
| `Tabs` | Switch between views of the same list | Segmented control. |
| `Pill` | A status | `tone`: `neutral`, `brand`, `positive`, `negative`, `warning`. |
| `Badge` | Unread count | Brand-coloured circle. |
| `DateTile` | Date at the start of an event row | `highlight` on the next event only. |
| `Dialog` | Confirmations and small forms | |
| `Spinner`, `EmptyState`, `ErrorMessage` | Loading, nothing here, failed | `ErrorMessage` is a soft red box. |

## App shell

Inside the app every `Page` header ends with the user menu (initials; profile,
appearance System/Lys/Mørk, sign out). It comes from `AppLayout` through
`HeaderEndContext`, so pages do nothing for it. On wide screens the sidebar can
be collapsed to icons; both choices are stored per device. Dark mode is decided
only in `src/styles/global.css` (device setting or `<html data-theme>`): never
use `prefers-color-scheme` anywhere else.

## Patterns

- **Read-only facts** (e-mail, role): a `Card` with a `<dl>` of label-left,
  value-right rows separated by hairlines. See `ProfilePage.module.css` `.facts`.
- **Form page**: `Page width="narrow"`, a `Section` per topic, a `Card` with the
  `Field`s, the save `Button` right-aligned at the bottom of the card, a "Lagret"
  status text next to it.
- **Toolbar** under the header: `display: flex; justify-content: space-between`,
  a ghost `Button size="sm"` on the left (filters such as "Vis tidligere") and
  quiet links on the right. See `CalendarPage.module.css`.
- **Event rows**: `DateTile` · title · muted "weekday time · place" · `Pill` or
  `Choice`.
- **Icons**: inline SVG, `stroke="currentColor"`, 20 px, `aria-hidden`. No emoji
  as icons.
- **Rows with several actions** (invite codes, groups, voice parts): name and
  `Pill`s on top, the actions as `ghost size="sm"` buttons on a line of their
  own below, a destructive one pushed right. Never put two or more buttons in a
  `ListItem`'s `end`: on a phone they squeeze the title. See
  `src/features/admin/admin.module.css` (`.rows`, `.row`, `.rowActions`).
- **Two fields side by side** (start/end time, voice part/role): a grid with
  `grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)`. Plain `1fr 1fr` lets an
  input push the second column out of the card.
- **Deleting things that take other data with them** (a group takes its
  messages and polls): a `Dialog` that says what goes, with a `danger` confirm.
- **Every text through `t()`**, with the key in both `nb` and `en`, nested (no
  dots inside a key). `src/i18n/keysUsed.test.ts` fails otherwise.

## Model pages

Copy these when you redo a page:

- `src/features/home/HomePage.tsx` + `HomeSections.tsx`: sections, lists,
  `DateTile`, `Choice`, `Pill`, empty states.
- `src/features/calendar/CalendarPage.tsx`: one header action, toolbar,
  month `Section`s, `ListItem` with `DateTile` and `Pill`.
- `src/features/profile/ProfilePage.tsx`: form page, read-only facts, `Choice`.
- `src/features/auth/LoginPage.tsx`: `CenterCard`.

## Checklist before a page is done

- [ ] No `style={{`, no hex colours, no `px` values that a token covers.
- [ ] Only shared components for buttons, inputs, lists and tabs.
- [ ] At most one brand-coloured action visible.
- [ ] Looks right at 390 px and 1280 px, in light and dark mode.
- [ ] Tests still pass (labels and button names did not change by accident).
