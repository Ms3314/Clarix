# Design System

Keep this file in sync with `frontend/src/index.css` and `frontend/src/components/ui/`. The direction is fixed: warm cream/charcoal look, sage-green accent, **Inter only** (no display or decorative fonts; the one exception is the brand wordmark), light and dark themes.

## Brand

The brand is the word "Clarix" in the Awesome brush script: use `components/Wordmark.jsx` (an outlined SVG that follows the text colour), never the icon next to typed text. The tab icon is the script "C" on green (`public/favicon.svg`); `public/icon.png` remains only as the tutor's avatar. Name mentions inside sentences stay in Inter. The font is licensed for personal use only; commercial use needs the author's written permission, and the font file must not be committed.

## Tokens (`index.css`, Tailwind `@theme`)

- **Colour (semantic, never raw `zinc-*`/hex in components):** `background`, `surface`, `card`, `muted`, `border`, `input`, `ring`, `foreground` (primary text), `soft` (secondary text), `muted-foreground` (tertiary text), `subtle` (disabled/decorative), `primary` (actions), `brand` (green used as text/icons), `destructive`, `ink` (high-contrast fill). Status: `success`, `warning`, `info`. Dark mode overrides the same names under `:root.dark`.
- **Type scale:** `text-2xs` (11px, captions/labels), `text-xs`, `text-sm` (default UI), `text-base` (reading text, chat), `text-lg`, `text-xl`, `text-2xl`, `text-3xl`. No arbitrary `text-[Npx]`. Headings are Inter `font-semibold tracking-tight`; page titles `text-3xl`, section titles `text-xl`. There is no serif face; do not add `font-serif` or load another font.
- **Radius:** `rounded-lg` for controls (buttons, inputs), `rounded-xl` for cards and panels, `rounded-2xl` for dialogs and the auth card, `rounded-full` for badges, chips and avatars.
- **Elevation:** `shadow-card` (resting cards), `shadow-float` (hover, popovers, auth card), `shadow-xl` only for dialogs and drawers.
- **Eyebrow labels:** `text-2xs font-semibold uppercase tracking-widest text-muted-foreground`, used sparingly (group labels), never for buttons.

Legacy: the dark theme still remaps the `zinc-*`, `emerald-*`, `amber-*`, `red-*` scales so older markup renders correctly. Do not add new uses of them.

## Components (`components/ui/`, shadcn-style, cva variants)

| Component | Use |
| --- | --- |
| `Button` | Every clickable action. Variants `default` (primary), `secondary`, `outline`, `ghost`, `destructive`, `link`; sizes `default` (h-10), `sm`, `lg`, `icon`, `icon-sm`. Supports `asChild`. |
| `Input`, `Textarea`, `Select`, `Label` | All form fields (`components/ui/input.jsx`). `Select` is a styled native select. |
| `Card` | Panels. |
| `Badge` | Status and type chips (`default`, `secondary`, `outline`, `success`, `warning`, `destructive`). |
| `Tabs` | Tab strip (`<Tabs value onChange tabs />`). |
| `Dialog` | Modals (Radix). |
| `EmptyState` | Icon, title, description, optional action. Use instead of ad-hoc "nothing here" text. |
| `PageHeader` | Page title, description, right-aligned actions. |
| `Checkbox` | In `components/ui/input.jsx`. |
| `Switch` | On/off setting inside a form (`<Switch label checked onChange />`). |
| `OptionCard` | One choice among a few, with icon and description (visibility, icon, role). |
| `AnswerOption` | A quiz answer: `idle`, `selected`, `correct`, `wrong`. |
| `Table`, `Td` | Data tables (students, scores). |
| `Progress` | Meters and "N of M answered". |
| `ConfirmDialog` | "Are you sure?" before something that cannot be undone. |
| `Sheet` | Side panels (Resources in Learn). |

Dates and counts go through `lib/format.js` (`formatDate`, `plural`).

App-level pieces: `PageLoader` (bobbing book; `compact` and `inline` variants, says "Waking the server up" after 4 s), `LoadError` (retryable failure state; distinguishes offline, 404/403 and other errors), `AuthCard` (standalone auth screens).

## Rules

1. Use the shared component first; add a variant rather than a one-off class string.
2. Colours come from the semantic tokens only. No inline `style` colours except user-chosen data (classroom banner colours). Large display type (above `text-3xl`) is only for the marketing and sign-in headings, the 404 number and the overview counts.
3. Every async surface needs three states: loading (`PageLoader`), failure (`LoadError`, never "not found" for a failed request) and empty (`EmptyState`).
4. Interactive elements need a visible focus ring (the shared components provide it) and an `aria-label` when they are icon-only.
5. Do not set `select-none` on content areas.

## Migration status

Every screen reachable from `App.jsx` uses the tokens and shared components. Not migrated: the unused components listed under "Dead / orphaned code" in [frontend.md](frontend.md), and the unreachable review-sheet modal in `ClassroomDetail`.
