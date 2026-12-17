# todo-list

Todo list built with React 19, TypeScript and Vite. Todos are saved in the browser's `localStorage`.

![Light and dark themes](docs/screenshots/light.png)

- Priorities (low, medium, high) and due dates with an optional time, shown as chips; overdue todos are flagged and can be
  moved to today or tomorrow in one tap.
- Type it all in the new todo: `Pay rent fri !high #home`, `Dentist tomorrow at 3pm`, `Call mom tomorrow`, `Water plants every
  monday`, `Trip dec 24`, `Renew in 2 weeks`. What was understood shows as chips before you add it;
  remove a chip to keep those words as text.
- Today view: everything due today or overdue, overdue first, with "Move all to today".
- Upcoming view: the next 7 days, one heading per day (overdue first), to see the week ahead.
- Select several todos (Select, next to Sort) to complete, move to today or tomorrow, tag or delete
  them together; each can be undone.
- Checklists: add steps to a todo when editing it; the row shows progress (2/5) and opens to tick
  steps off. A repeating todo's steps start over each time.
- Notes, and tags: type `#tags` when adding (`Buy milk #errands`) or edit them; filter by tag.
- Repeating todos: daily, every weekday, weekly, monthly or yearly, every so many of them (every 2
  weeks), and optionally counted from when you check it off rather than from its due date
  ("after done"). Checking one off moves it to its next date. Quick add understands
  `Standup every weekday`, `Bins every 2 weeks`, `Call grandma every other week` and
  `Water plants every 3 days after done`.
- Skip this time: a repeating todo you won't do this round moves to its next date without counting
  as done (row button, <kbd>S</kbd>, or several at once from Select). Each row shows how often it
  was done in the last 30 days.
- Start dates: `Renew passport jan 16 start dec 27`, or Start date when editing. Until then the todo
  stays out of Today, Upcoming and Active (All still shows it, marked "Starts Dec 27"); a repeating
  one moves its start date along with its due date.
- Completed view: what you finished, grouped by day, with a count for the last 7 days.
- Sort by due date or priority without losing your own order.
- Search across text, notes and tags, combined with the All / Today / Upcoming / Active / Completed filter.
- Drag the handle to reorder, or use the arrow keys on it (Alt+↑/↓ anywhere in a row).
- Recently deleted (footer): deleted todos stay 30 days and can be restored, one by one or all.
- Undo for Delete, Clear completed, checking off a repeating todo, moving due dates and Import (button in the toast, or Ctrl/⌘+Z).
- Shortcuts: <kbd>N</kbd> new task, <kbd>/</kbd> search, <kbd>?</kbd> for the rest: <kbd>J</kbd>/<kbd>K</kbd> move
  between todos, <kbd>X</kbd> check off, <kbd>E</kbd> edit, <kbd>S</kbd> skip, <kbd>T</kbd> move to today,
  <kbd>Delete</kbd> delete.
- Installed, the app icon shows how many todos are due today or overdue (where the system supports badges).
- Light and dark themes: follows the system until you pick one with the header toggle.
- Changes made in another tab show up immediately.
- Works offline and installs as an app: menu → Install app shows the browser's install prompt
  where it has one (Chrome, Edge, Android), or the steps (iPhone and iPad: Safari → Share → Add to
  Home Screen). A new version waits until you choose to reload.
- Installed, long-press its icon for New task, Today and Upcoming. On Android, "Share → To-do"
  from another app puts what you shared (a link, a title) in the new-todo box, ready to add.
- Backup & reminders (the menu at the top right): export the list as JSON and import it back, and
  optional reminders: a summary of what is due once a day, and a notification at each todo's time.
  On their own, browsers only run the app while it is open, so that is when they come; with sync
  and the reminders function set up (below), they come while it is closed too.
- Sync (optional): sign in with your email to keep the list in your account and on every device.
  Works offline; changes made on two devices at once are merged, not overwritten. Earlier
  versions (menu → Earlier versions) restore the whole list as it was: the server keeps one every
  10 minutes of changes and before any save that drops 3 or more todos, the last 30, up to 60 days.
- Shared lists (with sync): signed in, the list's name at the top switches between your own list
  and shared lists, and makes new ones. Everyone in a shared list sees it and can change it;
  changes merge as between your own devices. Invite people with a link from the menu (they open
  it and sign in); the owner can remove people or delete the list, anyone can leave. Reminders,
  the calendar feed and earlier versions cover your own list only.

Without sync, your todos live only in this browser. The app asks the browser not to clear them,
but export a backup now and then.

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

## Sync across devices (optional)

Sync uses a [Supabase](https://supabase.com) project (the free plan is enough). Without one the app
works as before, entirely in the browser, and leaves the Supabase library out of the build.

1. Create a project at supabase.com.
2. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql). It creates the `todo_lists`
   table, the row level security rules that keep each user's list private, and the
   `save_todo_list` function the app saves through. Running it again is safe.
3. In **Authentication → URL Configuration**, set the Site URL to
   `https://paul1205.github.io/todo-list/` and add it under Redirect URLs (add
   `http://localhost:5173/` too for `npm run dev`).
4. In **Authentication → Emails**, add `{{ .Token }}` to both the **Confirm signup** template (the
   email a new account gets) and the **Magic Link** template (every later sign-in), for example
   `<p>Or enter this code: {{ .Token }}</p>`. The installed app needs the code: links in the email
   open in the browser, not in the app.
5. Copy the project URL, which looks like `https://<project-ref>.supabase.co` with nothing after
   it (the `<project-ref>` is also in the dashboard's address bar), and from **Project Settings →
   API Keys** the `anon` (or publishable) key. Both are meant to be public; never use the
   `service_role` or secret key here. If you paste a longer address such as the `…/rest/v1/` API
   URL, the app keeps only the `https://<project-ref>.supabase.co` part.
6. In this repository, under **Settings → Secrets and variables → Actions → Variables**, add
   `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then run **Actions → Deploy to GitHub Pages → Run
   workflow**. For local development, put the same values in `.env.local` as `VITE_SUPABASE_URL`
   and `VITE_SUPABASE_ANON_KEY`.

Good to know:

- Supabase's built-in email sender is for testing: it sends only to members of your Supabase
  organization, a few emails an hour. To let other people sign in, set up custom SMTP under
  **Authentication → Emails**.
- To keep the app to yourself, sign in once, then turn off **Allow new users to sign up** under
  **Authentication → Sign In / Providers**.
- How it works: the list on the device stays the one the app uses, so it works offline. When
  signed in, changes are sent a moment after you make them, and the account's list is merged in
  on sign-in, on returning to the app, when back online and when another device saves (via
  Supabase Realtime). The merge is per todo and per field, so edits on two devices both survive;
  if both changed the same field, the last device to sync wins it. Each save names the revision it
  started from, and the database refuses a save if another device got there first, so nothing is
  silently overwritten. Users can only read their row; all writes go through that check.
- Signing in adds the device's todos to the account; where both have the same todo (say, from a
  restored backup), the account's version wins. A list left on the device by a different account
  is replaced, never uploaded. Signing out saves first, then removes the list from the device.
- **Delete account** (in the Sync menu, after a confirmation) removes the account and the list
  saved in it from Supabase. The device keeps its own copy and stops syncing; other signed-in
  devices sign themselves out on their next sync, also keeping their copy. Projects set up before
  this feature need `supabase/schema.sql` run again (it adds `delete_my_account` and makes saves
  from a deleted account fail).
- **Earlier versions** live in `todo_list_versions`, written by a trigger on `todo_lists` (users
  can only read their own; restoring saves the old list as a normal change, so it syncs and can be
  undone). Projects set up before this feature need `supabase/schema.sql` run again; until then the
  menu shows no versions.
- **Shared lists** live in `shared_lists` and `shared_list_members`. People in a list can read it
  and see each other's email addresses; every change goes through functions that check they are
  in it (and, to remove people or delete it, that they own it). Invite links are random tokens
  that can be replaced or turned off. A deleted account's shared lists pass to the next person in
  them. Projects set up before this feature need `supabase/schema.sql` run again; until then
  making a shared list fails with an error and nothing else changes.
- Tabs take turns to sync (Web Locks), and each sync writes the device's list and its record of
  what the server has together, so a tab or a crash cannot leave them out of step.
- `supabase/tests/run.sh` checks the SQL and its security rules on a plain PostgreSQL; CI runs it.

## Reminders while the app is closed (optional)

Browsers only run a web app while it is open. For reminders at other times, a server has to send
them through the browser's push service (Web Push). With sync set up, the Supabase project can do
that: a small function, `supabase/functions/send-reminders`, runs every minute, and sends each
device that turned reminders on its morning summary (at 9:00 its local time, when something is
due or overdue) and a notification at each todo's time. That is about 45,000 function calls a
month, well within Supabase's free plan.

1. Run [`supabase/schema.sql`](supabase/schema.sql) again in the **SQL Editor** (it adds the
   `push_subscriptions` table and the functions that fill it).
2. Create an access token at **supabase.com → Account → Access Tokens**, and add it to this
   repository under **Settings → Secrets and variables → Actions → Secrets** as
   `SUPABASE_ACCESS_TOKEN`.
3. Run **Actions → Deploy Supabase functions → Run workflow**. The first run creates the VAPID
   keys that sign the reminders and keeps them in Supabase (**Edge Functions → Secrets**); later runs
   keep them.
4. Open [`supabase/reminders.sql`](supabase/reminders.sql), replace `YOUR-PROJECT-REF` with your
   project's ref, and run it in the **SQL Editor**. It schedules the function every minute with
   pg_cron.
5. In the app, sign in to sync, open the menu and turn on **Remind me about due tasks**. The text
   under it says when this device gets reminders while the app is closed.

Good to know:

- Each device subscribes on its own and uses its own time zone. Turning reminders off, or signing
  out, stops them for that device; deleting the account stops them everywhere.
- iPhone and iPad only allow it for the installed app: add it to the Home Screen first (iOS 16.4+).
- A reminder for a todo's time goes out within a minute of it. One missed by more than six hours
  (say, the schedule was off) is skipped rather than sent late. More than three due at once arrive
  as one notification.
- While a device gets push reminders, it does not also remind on its own, so nothing comes twice.
- A reminder about one todo has **Done** and **Snooze 1 hour** buttons (Chrome and Edge on
  Windows, macOS, Android and ChromeOS; Safari shows no buttons). They change the todo in your
  account without opening the app, and open apps pick the change up within seconds. Done on a
  repeating todo moves it to its next date, as checking it off does. Each reminder carries a
  token signed by the function, valid for 7 days and only for that todo as it was then: if the
  todo was changed or done since, the button does nothing. After updating from a version without
  the buttons, run **Deploy Supabase functions** again.
- Push services only see encrypted messages; the function reads the list with the service role,
  which only exists inside Supabase.
- `deno test` in `supabase/functions/send-reminders` runs the function against a fake Supabase and
  a local push service (CI does too; see `.github/workflows/ci.yml` for the flags).

## Calendar feed (optional)

With sync set up, your dated tasks can show in Google Calendar, Apple Calendar or Outlook. The
app gives you a private link; the calendar subscribes to it, and a small function,
`supabase/functions/calendar-feed`, answers it with your active tasks that have a due date: all-day
events, or 30-minute events at their time. Repeating tasks repeat in the calendar too, where the
calendar can say it the same way (not "after done", and not monthly on the 29th–31st or yearly on
Feb 29, which show only their next date).

1. Run [`supabase/schema.sql`](supabase/schema.sql) again in the **SQL Editor** (it adds the
   `calendar_feeds` table and the `calendar_feed` function).
2. Run **Actions → Deploy Supabase functions → Run workflow** (with the `SUPABASE_ACCESS_TOKEN`
   secret from the reminders setup above; make a new token if that one expired). It deploys both
   functions.
3. In the app, open the menu and choose **Get calendar link**, then add it to your calendar:
   - Google Calendar (on the web): **Other calendars → + → From URL**.
   - Apple Calendar: **File → New Calendar Subscription**.
   - Outlook: **Add calendar → Subscribe from web**.

Good to know:

- Calendars fetch subscribed links on their own schedule: Google every several hours, others more
  often. It is for seeing your week, not for reminders.
- Anyone with the link can see the tasks in it. **New link…** replaces it (the old one stops
  working) and **Turn off** removes it. Deleting the account removes it too.
- Times are shown as written, in whatever time zone the calendar is in.
- `deno test` in `supabase/functions/calendar-feed` runs the function against a fake Supabase.
