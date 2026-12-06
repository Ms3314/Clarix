# Design System

Keep this file in sync with `frontend/src/index.css` and `frontend/src/components/ui/`. The direction is fixed: warm cream/charcoal look, sage-green accent, **Inter only** (no display or decorative fonts), light and dark themes.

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

App-level pieces: `PageLoader` (bobbing book; `compact` and `inline` variants, says "Waking the server up" after 4 s), `LoadError` (retryable failure state; distinguishes offline, 404/403 and other errors), `AuthCard` (standalone auth screens).

## Rules

1. Use the shared component first; add a variant rather than a one-off class string.
2. Colours come from the semantic tokens only. No inline `style` colours except user-chosen data (classroom banner colours).
3. Every async surface needs three states: loading (`PageLoader`), failure (`LoadError`, never "not found" for a failed request) and empty (`EmptyState`).
4. Interactive elements need a visible focus ring (the shared components provide it) and an `aria-label` when they are icon-only.
5. Do not set `select-none` on content areas.

## Migration status

Done: Learn (including `components/learn/*`), Dashboard, classroom page shell (header, tabs, overview, announcements, students), forgot/reset password, sign-in inputs and button.
Still on hand-rolled markup: `QuizTab`, `ClassroomSettings`, `ResourceBrowser`/`ResourcesTab`, `CreateClassroom`, `CreateClassroomModal`, `Settings`, `JoinPage`. They already use semantic colour tokens; their buttons and inputs still need to move to `Button`/`Input`.
