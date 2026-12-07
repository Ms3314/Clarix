# Frontend

`frontend/` - package name `miniproject`. React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), react-router-dom 7, Zustand 5, axios,
`@tanstack/react-query` (all cached server data, see Caching), sonner for toasts, lucide-react, react-markdown + remark-gfm,
`@embedpdf/react-pdf-viewer` (annotating viewer), `react-pdf` / `pdfjs-dist` (thumbnails), shadcn-style Radix primitives in `src/components/ui/`. JavaScript/JSX only (no TypeScript).
Path alias `@` -> `src` (`frontend/vite.config.js`). Scripts: `npm run dev | build | lint | preview`. ESLint 9 flat config (`frontend/eslint.config.js`) with `no-unused-vars` ignoring names that start with an uppercase letter or `_` (`varsIgnorePattern: '^[A-Z_]'`).
`frontend/README.md` is the untouched Vite template text.

## Routing (`src/App.jsx`)

| Route | Page | Guard |
| --- | --- | --- |
| `/` | `Landing` - public landing page (hero with a static tutor preview in `components/landing/TutorPreview`, what teachers and students get, links to `/demo`; marketing only, with one footer link to the portfolio page for how it works) | `GuestRoute` (redirects to `/dashboard` if a token exists) |
| `/login` | `Index` - login / register toggle (register has a student/teacher role picker) | `GuestRoute` |
| `/demo`, `/demo/enter` | `DemoLanding` / `DemoEnter` - email-gated demo | none |
| `/forgot-password` | `ForgotPassword` - asks for an email, shows a generic confirmation | guests only |
| `/reset-password?token=` | `ResetPassword` - new password form, then back to sign in | none |
| `/join/:code` | `JoinPage` - public classroom preview + join | none |
| `/learn` | `Learn` - RAG tutor chat inside the app shell (`ProtectedLayout`) | `ProtectedLayout` |
| `/dashboard` | `Dashboard` | `ProtectedLayout` (sidebar `AppLayout`) |
| `/classroom/new` | `CreateClassroom` | `ProtectedLayout` |
| `/classroom/:id` | `ClassroomDetail` | `ProtectedLayout` |
| `/settings` | `Settings` - profile picture, account info, logout | `ProtectedLayout` |
| `*` | `NotFound` | none |

Guards only check that `localStorage['clarix_token']` exists; real validation happens when an API call returns 401 (axios interceptor clears the token and sets `window.location.href = '/login'`).
`AuthHydrator` calls `authStore.hydrate()` on load. `App.jsx` mounts both sonner's `<Toaster>` and a local `ui/toaster.jsx` that renders `null` (stub); toasts are sonner only.

## State and caching

### Caching (`src/lib/queries.js`, `src/lib/queryClient.js`)

Server data is read through TanStack Query: cached data renders at once, and anything older than its stale time is refetched in the background when a screen mounts, a classroom tab is switched, or the window regains focus (not for chat messages). Spinners are only for data never loaded in this session. Nothing polls. The cache is **memory only** (a reload starts empty) and entries are kept until reload or logout.

| Data | Stale after | Refreshed early by |
| --- | --- | --- |
| Classroom list, classroom details, folders, files, teacher's files | 5 min | create, join, settings, rename, upload, folder create/delete, move, delete |
| Announcements, quiz list | 1 min | post, create, edit, generate, delete, quiz submit |
| Students, pending requests, quiz scores and leaderboard | 30 s | invite, approve, reject, quiz create/edit/delete/submit |
| Chat session list and past messages | 5 min | sending a message (refetched on next open) |
| Profile details | 5 min | picture upload or delete |

Not cached: auth calls, the tutor usage counter, a quiz being taken or edited, PDF annotations, the public invite preview.

- A new read goes in `queries.js`; a new mutation calls the matching `refresh*` helper there.
- `queryClient.clear()` runs on login, demo entry, logout (`resetAllStores`) and on any 401. `main.jsx` reloads the tab when another tab changes `clarix_token`.
- A student approved by a teacher can wait up to 5 min (or reload) to see the classroom.

### Zustand (`src/stores/`)

- `authStore` - `user`, `fetchUser` (5-min staleness, `GET /auth/me`), `setUser`, `logout` (removes token, `resetAllStores`; no server call), `hydrate`.
- `uploadStore` - sequential upload queue (`addFiles` -> `processNext`, `retryAll`, `clearAll`) feeding the global `UploadBanner` in `layouts/AppLayout.jsx`; uploads each PDF straight to Supabase Storage with a signed URL (`.../resources/upload-url`), then calls `.../resources/register` so the API never receives the file body.
- `lib/resetStores.js` - clears the query cache and both stores.

### Static assets

`frontend/vercel.json` serves `/assets/*` (content-hashed by Vite) with `Cache-Control: public, max-age=31536000, immutable`, and the SPA rewrite skips that path so a missing old file is a 404, not `index.html` cached for a year.

## Pages worth knowing

- **ClassroomDetail** (~880 lines) - the hub. Tabs: Overview, Students, then Announcements / Resources / Quizzes (shown only when the classroom's flag is on), plus Settings (teacher). Handles announcements, inviting students by email, approving/rejecting pending joins (teacher), folder create/delete, move/delete resources, upload dialog, and a "review sheet" generator that calls the legacy stateless `POST .../chat` and downloads the answer as `.txt`. Embeds `ResourceBrowser`, `PdfViewerPanel`, `ClassroomSettings`, `QuizTab`. Classroom rename via `PUT /classrooms/{id}` with only `{name}` (which resets other editable fields to defaults, see backend `ClassroomUpdate`).
- **QuizTab** (~870 lines) - list / create / edit / take / results / leaderboard modes; manual builder (4 options) and AI generation from the class notes (topic, difficulty, count; sends `title: "Quiz: <topic>"`; warns when fewer questions come back); teacher sees each AI question's explanation and source quote, attempts and leaderboard; student attempts once.
- **Learn** - lives in the app shell; pieces are in `components/learn/` (`ConversationList`, `Message`, `Composer`, `SourceDrawer`, `Markdown`, `groupSessions`). Conversations are grouped Today / Yesterday / Previous 7 days / Older from `created_at`. The first message creates a session automatically. Assistant messages carry `sources` (notes by page, past papers by paper and question; stored in `chat_messages.sources`) shown as chips that open the cited PDF in a drawer at that page. Copy button, suggested prompts, mobile history drawer. The bottom of the conversation list shows tutor questions left today (`components/usage/SidebarUsage`, links to Settings). It renders at once from the cached count (`components/usage/tutorUsage.js` also keeps the two numbers in `localStorage` per user), refreshes from `GET /usage`, and updates from each answer. Answers stream in word by word (`postStream` in `lib/api.js`, axios with the fetch adapter); "Thinking…" shows until the first words, and sources appear when the answer is finished.
- **ResourceBrowser** - folder/file grid with drag-to-move; PDF thumbnails via `react-pdf` (pdf.js worker is loaded from `unpkg.com`, an external CDN dependency).
- **PdfViewerPanel** - views a resource in `@embedpdf/react-pdf-viewer` and auto-saves annotations (exports every 3 s and `PUT`s `.../annotations` when the snapshot changed).
- **Dashboard** - teacher: classrooms + all owned resources (`/teacher/resources`) + "Add New Classroom"; student: join by invite code (`POST /classrooms/join`).
- **CreateClassroom** / **ClassroomSettings** - name, description, subject, syllabus (read by the AI tutor), icon (sigma/flask/scroll), banner (upload or preset Unsplash image URL), public/private, feature toggles; create also takes co-teacher emails.
- **Settings** - a Usage card first (`components/usage/UsageCard`, `GET /usage`: tutor questions, AI quizzes and per-classroom uploads with reset time), then `GET /profile/me/details`, upload (client-side 5 MB check) / delete profile picture, logout.
- **Index** - `POST /auth/login`, `POST /auth/signup`; errors surface through `alert()`.
- **JoinPage** - `GET /classrooms/info/{code}`, then `POST /classrooms/join`; logged-out users are sent to `/login` with `join_redirect` saved.

## API layer

`src/lib/api.js`: axios instance, `baseURL: 'http://localhost:8000'` (**hardcoded, no env var**), `withCredentials: true`, Bearer header from localStorage, 401 -> clear token + redirect to `/login`.
Backend endpoints with **no frontend caller**: `DELETE /classrooms/{id}`, `DELETE .../students/{sid}`, `PUT .../folders/{fid}` (rename), `PUT .../resources/{rid}` (rename), `PUT .../resources/move-batch`, `GET .../chat/history`, `GET /profile/{user_id}/picture`.
All endpoints are listed in [backend.md](backend.md).

## Styling

Actual UI is a **light, warm theme** (page bg `#faf8f6`, borders `#e8e4e0`, accent green `#4a7c59`; Inter from Google Fonts in `index.html`) using Tailwind utilities. Theme tokens are in `src/index.css` (`@theme`).

### Typography

One family only: **Inter** (`font-sans`, the default for all UI text, inherited by buttons/inputs and sonner toasts). The serif display face (Playfair Display) was removed; do not add another font.

### Light / dark theme

- Tailwind `dark` variant is class-based (`@custom-variant dark` in `src/index.css`); the `dark` class lives on `<html>`.
- `src/index.css` holds the light palette in `@theme` and a warm-charcoal dark palette in `:root.dark` (same semantic tokens, plus remapped `zinc-*`, `emerald/amber/red/blue/green/orange-*` scales so existing utility classes adapt without `dark:` prefixes).
  Extra semantic tokens beyond shadcn's: `surface` (subtle panel bg), `brand` (green for text/icons; lighter in dark), `soft`, `subtle`, `line-strong`, `ink`/`ink-foreground` (inverted solid buttons).
  Use tokens (`bg-card`, `border-border`, `text-muted-foreground`, `text-brand`, ...) instead of hard-coded hex or `bg-white`; `text-white` is fine on green (`bg-primary`) buttons.
- `index.html` has an inline script that applies the `dark` class before first paint (no flash). `components/theme-provider.jsx` (`ThemeProvider`, `useTheme`, mounted in `App.jsx`) keeps it in sync, persists an explicit choice in `localStorage['clarix_theme']` (`light` | `dark`), and defaults to / follows `prefers-color-scheme` until one is made. sonner's `<Toaster>` receives the theme.
- `components/ThemeToggle.jsx` sits in the sidebar header (`AppSidebar`), and as a `floating` fixed top-right button on `Index`, `JoinPage` and `NotFound`.
- Orphaned files (`ClassroomNav`, `StudentsTab`, `ResourcesTab`) still use inline hard-coded colors and are not themed.

## Dead / orphaned code

Nothing imports these (the barrel `components/classroom/index.js` re-exports some of them but is itself unused): `ClassroomTabs`, `OverviewTab`, `ResourcesTab`, `StudentsTab`, `ClassroomNav`, `CreateClassroomModal`,
`components/StudentProfileCard`, `hooks/use-toast.jsx`, `lib/supabase.js` (a Supabase JS client with placeholder URL/key from `VITE_SUPABASE_*`; the frontend uploads through the backend instead, so `@supabase/supabase-js` is an unneeded dependency),
and the Vite template leftovers `src/App.css`, `src/assets/*`. `frontend/public/icons.svg` is also unreferenced by the code reviewed.
