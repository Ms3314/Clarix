# Frontend

`frontend/` - package name `miniproject`. React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), react-router-dom 7, Zustand 5, axios,
`@tanstack/react-query` (all cached server data, see Caching), sonner for toasts, lucide-react, react-markdown + remark-gfm,
`@embedpdf/react-pdf-viewer` (annotating viewer), `react-pdf` / `pdfjs-dist` (thumbnails), shadcn-style Radix primitives in `src/components/ui/`. JavaScript/JSX only (no TypeScript).
Path alias `@` -> `src` (`frontend/vite.config.js`). Scripts: `npm run dev | build | lint | preview`. ESLint 9 flat config (`frontend/eslint.config.js`) with `no-unused-vars` ignoring names that start with an uppercase letter or `_` (`varsIgnorePattern: '^[A-Z_]'`).
`frontend/README.md` is the untouched Vite template text.

## Routing (`src/App.jsx`)

| Route | Page | Guard |
| --- | --- | --- |
| `/` | `Landing` - public landing page (hero with a static tutor preview in `components/landing/TutorPreview`, a "See it in action" gallery of classroom screenshots from `src/assets/shots` (`<name>-light.webp` / `<name>-dark.webp`, imported in `components/landing/Gallery`), what teachers and students get, links to `/demo`; marketing only, with one footer link to the portfolio page for how it works) | `GuestRoute` (redirects to `/dashboard` if a token exists) |
| `/login` | `Index` - login / register toggle (register has a student/teacher role picker) | `GuestRoute` |
| `/demo`, `/demo/enter` | `DemoLanding` / `DemoEnter` - email-gated demo | none |
| `/forgot-password` | `ForgotPassword` - asks for an email, shows a generic confirmation | guests only |
| `/reset-password?token=` | `ResetPassword` - new password form, then back to sign in | none |
| `/join/:code` | `JoinPage` - public classroom preview + join | none |
| `/learn` | `Learn` - RAG tutor chat inside the app shell (`ProtectedLayout`) | `ProtectedLayout` |
| `/dashboard` | `Dashboard` | `ProtectedLayout` (sidebar `AppLayout`) |
| `/classroom/new` | `CreateClassroom` | `ProtectedLayout` |
| `/classroom/:id` (`?tab=Quizzes` etc.) | `ClassroomDetail` | `ProtectedLayout` |
| `/classroom/:id/quizzes/new`, `/:quizId`, `/:quizId/edit` | `QuizEditor`, `QuizPage`, `QuizEditor` | `ProtectedLayout` |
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
| Students, pending requests, quiz scores | 30 s | invite, approve, reject, quiz create/edit/delete/submit |
| Chat session list and past messages | 5 min | sending a message (refetched on next open) |
| Profile details | 5 min | picture upload or delete |

Not cached: auth calls, the tutor usage counter, an open quiz (`useQuizDetail`), PDF annotations, the public invite preview.

- A new read goes in `queries.js`; a new mutation calls the matching `refresh*` helper there.
- `queryClient.clear()` runs on login, demo entry, logout (`resetAllStores`) and on any 401. `main.jsx` reloads the tab when another tab changes `clarix_token`.
- A student approved by a teacher can wait up to 5 min (or reload) to see the classroom.

### Zustand (`src/stores/`)

- `authStore` - `user`, `fetchUser` (5-min staleness, `GET /auth/me`), `setUser`, `logout` (removes token, `resetAllStores`; no server call), `hydrate`.
- `uploadStore` - sequential upload queue (`addFiles` -> `processNext`, `retryAll`, `clearAll`) feeding the global `UploadBanner` in `layouts/AppLayout.jsx`; uploads each PDF straight to Supabase Storage with a signed URL (`.../resources/upload-url`), then calls `.../resources/register` so the API never receives the file body. The Storage upload uses `lib/supabase.js`, which needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see `frontend/.env.example`).
- `learnStore` - the classroom and chat the Learn page is on; reset on entering and leaving Learn.
- `lib/resetStores.js` - clears the query cache and the stores.

### Static assets

`frontend/vercel.json` serves `/assets/*` (content-hashed by Vite) with `Cache-Control: public, max-age=31536000, immutable`, and the SPA rewrite skips that path so a missing old file is a 404, not `index.html` cached for a year.

## Pages worth knowing

- **ClassroomDetail** - the hub. Tabs (kept in `?tab=`): Overview, Students, then Announcements / Resources / Quizzes (shown only when the classroom's flag is on), plus Settings (teacher). Overview has one dated "Recent activity" list (`components/classroom/RecentActivity`, five newest). Handles announcements, inviting students, approving/rejecting pending joins, folder create/delete, move/delete resources and the upload dialog. Embeds `ResourceBrowser`, `PdfViewerPanel`, `ClassroomSettings`, `QuizTab`. The "review sheet" generator code is still there but nothing calls it, so it cannot be reached. Classroom rename sends only `{name}` (which resets other editable fields, see backend `ClassroomUpdate`).
- **Quizzes** - `QuizTab` holds the AI generator (teacher) and the list ("Scored 80%" for students, attempt count for teachers). `QuizPage` is one quiz: a student takes it (all questions on one page, progress and Submit always visible) or reviews it (score, own answers, correct answers, explanation and source quote); a teacher sees Questions and a ranked Scores table. `QuizEditor` creates and edits; once a quiz has an attempt only title and description can change. Shared pieces are in `components/quiz/`.
- **App sidebar** - drag its right edge to resize it (220 to 420px, never over 40% of the window; arrow keys work too; double-click resets to 256px), kept in `localStorage['clarix_sidebar_width']`. It stays in view while the page scrolls. `SidebarResizer` in `components/ui/sidebar.jsx`.
- **Learn** - lives in the app shell; pieces are in `components/learn/` (`SidebarChats`, `ResourcePanel`, `PickerMenu`, `Message`, `Composer`, `PdfPanel`, `Quote`, `Markdown`, `groupSessions`). There is one sidebar: while on `/learn`, `AppSidebar` nests all the user's chats (every classroom, newest first; one `chat/sessions` request per classroom) under Learn, with a `+` for a new one; opening a chat switches to its classroom; `stores/learnStore` shares the selection with the page. Conversations are grouped Today / Yesterday / Previous 7 days / Older from `created_at`. "New conversation" saves nothing; the session is created by the first question, and empty sessions are hidden. A new chat lists the classrooms; A selector inside the message box picks the classroom. A Resources card, opened by the list icon at the top right, floats over the chat (the chat does not resize; it is closed on arrival, and a click elsewhere or Escape closes it). It shows the files as first-page thumbnails (`components/PdfThumb`, loaded when scrolled into view) grouped by folder, and the latest answer's sources. Assistant messages carry `sources` (notes by page, past papers by paper and question; stored in `chat_messages.sources`) shown as chips that open the cited PDF at that page. **Chat with PDF** (`PdfPanel`, react-pdf with a text layer): a file from the Resources card or a source chip opens in a side window on the right (full screen below 768px), the app sidebar hides until it is closed, and the window's left edge drags between 360 and 900px (`localStorage['clarix_pdf_width']`). Pages scroll continuously (only those near the screen are drawn), the page counter follows, and the arrows jump. Selecting text offers "Ask about this" / Copy; the passage (2,000 characters at most) appears as a quote in the message box, is sent as `selection` together with the page's text, and stays above the question. Scanned pages have no selectable text and say so. Copy button. The foot of the sidebar shows tutor questions left today (`components/usage/SidebarUsage`, links to Settings). It renders at once from the cached count (`components/usage/tutorUsage.js` also keeps the two numbers in `localStorage` per user), refreshes from `GET /usage`, and updates from each answer. Answers stream in word by word (`postStream` in `lib/api.js`, axios with the fetch adapter); "Thinking…" shows until the first words, and sources appear when the answer is finished.
- **ResourceBrowser** - folder/file grid with drag-to-move; PDF thumbnails via `react-pdf` (pdf.js worker is loaded from `unpkg.com`, an external CDN dependency).
- **PdfViewerPanel** - views a resource in `@embedpdf/react-pdf-viewer` and auto-saves annotations (exports every 3 s and `PUT`s `.../annotations` when the snapshot changed).
- **Dashboard** - teacher: classrooms + all owned resources (`/teacher/resources`) + "Add New Classroom"; student: a "Join classroom" button opening a dialog for the invite code.
- **CreateClassroom** / **ClassroomSettings** - name, description, subject, syllabus (read by the AI tutor), banner (upload or preset), public/private; settings also has icon (sigma/flask/scroll) and feature toggles; create also takes co-teacher emails. Both have an "Upload syllabus (PDF or photo)" button (`SyllabusUpload`) that fills the box with the text read from the file (appended if the box has text), for the teacher to edit. "Add resources" opens `UploadDialog`, a staging area: choose or drag in PDFs as many times as you like, set each file's type (guessed from the file name), remove any, then press Upload to send them all; closing the dialog keeps the list. `uploadStore` then uploads up to 3 files at once and never locks the button. In the resource browser, the teacher's delete button is always visible and asks for confirmation (`ConfirmDialog` in ClassroomDetail) before deleting. Create shows an editable invite code that is never sent; the backend generates its own.
- **Settings** - a Profile card (click the picture to change it, Remove picture link), a Usage card (`components/usage/UsageCard`, `GET /usage`: daily and monthly bars with percent left) and Log out.
- **Index** - `POST /auth/login`, `POST /auth/signup`; errors surface through `alert()`.
- **JoinPage** - `GET /classrooms/info/{code}`, then `POST /classrooms/join`; logged-out users are sent to `/login` with `join_redirect` saved.

## API layer

`src/lib/api.js`: axios instance, `baseURL: VITE_API_URL`, default `http://localhost:8000`, `withCredentials: true`, Bearer header from localStorage, 401 -> clear token + redirect to `/login`.
Backend endpoints with **no frontend caller**: `DELETE /classrooms/{id}`, `DELETE .../students/{sid}`, `PUT .../folders/{fid}` (rename), `PUT .../resources/{rid}` (rename), `PUT .../resources/move-batch`, `GET .../chat/history`, `GET /profile/{user_id}/picture`, `GET .../quizzes/{qid}/leaderboard`.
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
`components/StudentProfileCard`, `hooks/use-toast.jsx`,
and the Vite template leftovers `src/App.css`, `src/assets/*`. `frontend/public/icons.svg` is also unreferenced by the code reviewed.
