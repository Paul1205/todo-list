# todo-list

Todo list built with React 19, TypeScript and Vite. Todos are saved in the browser's `localStorage`.

![Light and dark themes](docs/screenshots/light.png)

- Priorities (low, medium, high) and due dates, shown as chips; overdue todos are flagged.
- Notes, and tags: type `#tags` when adding (`Buy milk #errands`) or edit them; filter by tag.
- Repeating todos (daily, weekly, monthly, yearly): checking one off moves it to its next date.
- Sort by due date or priority without losing your own order.
- Search across text, notes and tags, combined with the All / Active / Completed filter.
- Drag the handle to reorder, or use the arrow keys on it (Alt+↑/↓ anywhere in a row).
- Undo for Delete, Clear completed, checking off a repeating todo and Import (button in the toast, or Ctrl/⌘+Z).
- Shortcuts: <kbd>N</kbd> new task, <kbd>/</kbd> search.
- Light and dark themes: follows the system until you pick one with the header toggle.
- Changes made in another tab show up immediately.
- Works offline and installs as an app; a new version waits until you choose to reload.
- Backup & reminders (below the list): export the list as JSON and import it back, and an optional
  once-a-day notification for tasks due today. Browsers only run the app while it is open, so the
  reminder comes when you open it (or at midnight if it is left open).

Your todos live only in this browser. The app asks the browser not to clear them, but export a
backup now and then.

Live at **https://paul1205.github.io/todo-list/**, deployed by GitHub Actions on every push to `master` (`.github/workflows/deploy.yml`).

Requires Node.js 22.13+ (or 24+).

```bash
npm install
npm run dev        # start the dev server
npm test           # run the unit tests (Vitest, watch mode)
npm run test:e2e   # end-to-end and accessibility tests in a real browser (Playwright, axe)
npm run lint       # ESLint, with type-aware typescript-eslint rules
npm run typecheck  # tsc --noEmit
npm run build      # typecheck, then production build into dist/
npm run preview    # serve the production build
```

TypeScript is pinned to 6.0.x because typescript-eslint does not yet support TypeScript 7.

`overrides` in `package.json` moves `workbox-build` (used only to build the offline service worker)
from glob 11 to glob 14, which fixes glob and minimatch advisories (GHSA-c6wh-w8c3-cv3g,
GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249). Remove it once `workbox-build` depends on glob 14 itself.

The end-to-end tests build the app, serve it under `/todo-list/` like GitHub Pages, and run on a
desktop and a phone profile. Run `npx playwright install chromium` once first.
App icons in `public/` are rendered from `public/favicon.svg` by `node scripts/generate-icons.mjs`.
