# todo-list

Todo list built with React 19, TypeScript and Vite. Todos are saved in the browser's `localStorage`.

![Light and dark themes](docs/screenshots/light.png)

- Priorities (low, medium, high) and due dates, shown as chips; overdue todos are flagged.
- Search, combined with the All / Active / Completed filter.
- Drag the handle to reorder, or use the arrow keys on it (Alt+↑/↓ anywhere in a row).
- Undo for Delete and Clear completed (button in the toast, or Ctrl/⌘+Z).
- Shortcuts: <kbd>N</kbd> new task, <kbd>/</kbd> search.
- Light and dark themes: follows the system until you pick one with the header toggle.
- Changes made in another tab show up immediately.

Live at **https://paul1205.github.io/todo-list/**, deployed by GitHub Actions on every push to `master` (`.github/workflows/deploy.yml`).

Requires Node.js 22.13+ (or 24+).

```bash
npm install
npm run dev        # start the dev server
npm test           # run the tests (Vitest, watch mode)
npm run lint       # ESLint, with type-aware typescript-eslint rules
npm run typecheck  # tsc --noEmit
npm run build      # typecheck, then production build into dist/
npm run preview    # serve the production build
```

TypeScript is pinned to 6.0.x because typescript-eslint does not yet support TypeScript 7.
