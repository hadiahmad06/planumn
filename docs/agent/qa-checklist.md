# QA checklist for the bar-A switch

> Written by **Hadi's Claude** (L8a worker), 2026-12-07.

The human pass Hadi runs on the beta host before planu.mn serves v2 (launch ticket L8, `launch-plan.md`). Run it at desktop width (about 1280 px) and at 375 px, in a normal and a private window. Tick or write down what differs; file each bug as its own issue. `e2e/` covers the happy paths with a stubbed catalog; this list is for what only real data, real Supabase and a real device show.

## 0. Before you start

- [ ] Beta host is the one the Supabase redirect URLs and env vars were set up for (L7). `/auth` shows sign-in, not a "not configured" notice.
- [ ] Footer and info pages credit GopherGrades / Social Coding at UMN and show one "data through" term (L2).
- [ ] APAS import is off as L4 decided: `/plan/apas` is a 404. `NEXT_PUBLIC_APAS_IMPORT` is a build-time variable; unset in a production build means off, so this passes only if the deployed build was not made with it set to `1`.

## 0b. Cloudflare Worker and D1 (the host the switch lands on)

From `cloudflare.md`, "Not yet run on Cloudflare itself". Do these on the deployed Worker, not `wrangler dev`.

- [ ] D1 database `planumn-catalog` is loaded: `npm run export:d1`, then `npx wrangler d1 execute planumn-catalog --remote --file .wrangler/catalog-d1.sql` (not atomic: reload at a quiet time). The Worker reads D1, not `data/catalog.db`.
- [ ] Search, course preview, departments, the Lib Ed filter and `/api/libed` return real data on the Worker.
- [ ] Upload a transcript at `/plan/import` three times in a row; every upload finishes (the pdf2json hang, #118).
- [ ] First request after a deploy (cold isolate) on `/`, `/plan/new`, a program's requirements and `/api/libed`: no Cloudflare error 1102 (CPU limit, 10 ms on the free plan). Then check CPU time and rows read in Workers observability.
- [ ] Latency is acceptable on a cold and a warm request.
- [ ] Dashboard has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and the secret `SUPABASE_SERVICE_ROLE_KEY`; the Supabase redirect URL is the Worker host.
- [ ] The signed-in flows in section 2 all work on the Worker (never run there yet).

## 1. Signed out

- [ ] `/` loads; "Start a plan" opens `/plan/new`.
- [ ] Rename the plan (type, Enter). Add a major and a minor from the rail's "Add your major or minor".
- [ ] Add a course three ways: drag from search, `+` on the selected semester, drag from the requirements rail. Move it with drag and with the `‹ ›` arrows (fall-only courses skip Spring and Summer). Remove it. Reload: the plan is back ("Saved in this browser").
- [ ] Add AP/IB/transfer credit and an earlier year; collapse and expand a year; the credit total (`n/120 cr`) follows.
- [ ] `/plans` signed out explains that sign-in is needed, with a way to sign in. `/plans/compare` the same.
- [ ] Keyboard only: Tab reaches search, toolbar, rail and every semester; `Ctrl/Cmd+K` focuses search; Enter/`+` adds; Esc closes menus and dialogs; focus is always visible and never trapped.

## 2. Signed in

- [ ] "Create account" with a new email, confirm, land back in the app. Sign out, sign in (the menu entry is "Sign in / Create account"). Wrong password shows an error, not a blank page.
- [ ] Account menu: Settings, sign out, delete account (throwaway account only). Deletion works only if `SUPABASE_SERVICE_ROLE_KEY` is set; without it `/auth/delete` answers "Account deletion is unavailable. Contact ...", and that is a deploy bug, not a code bug.
- [ ] The signed-out autosave plan is offered or carried into the account without silent loss.
- [ ] Create, rename, save, reload: the plan is in `/plans` and opens with every course, lock, placeholder and program intact.
- [ ] Edit on two devices or tabs: the later save either wins visibly or warns; no "The plan is invalid" on a plan made today.
- [ ] Delete a plan: it moves to the Recycle bin on `/plans` ("Recovery ends ..."). Recover it; delete again and use "Delete forever"; "clear the recycle bin" asks first. Browser autosave has no recycle bin.
- [ ] Compare two plans at `/plans/compare`.
- [ ] 2025 plans do not appear: v2 uses a fresh plans table (L19, `launch-plan.md`). A plan with a missing title or lock must not open and then fail every save.

## 3. Saving

- [ ] Status line moves from "Saving" to "Saved ..." after each edit (signed out: "Saved in this browser").
- [ ] Close the tab right after an edit and reopen: the edit is there.
- [ ] Failed save (signed in, go offline in devtools, edit): "Saving failed." with a "Retry save" button appears; Retry works once back online. There is no online/offline detection and no automatic retry on reconnect, so if it does not recover by itself, that is expected behaviour to decide on, not necessarily a bug.
- [ ] Signed out with browser storage blocked or full: the save error ("The plan could not be saved." or "Saving failed. Keep this page open and retry.") shows, the editor still works.

## 4. Sharing

- [ ] "Share snapshot" gives a `/share#v1.` link; copy works; Esc closes the dialog.
- [ ] Open it in a private window: read-only, no editor controls, title, programs and courses match.
- [ ] Edit the plan afterwards: the old link still shows the old plan.
- [ ] Signed out: "Copy to browser autosave" asks before replacing an existing autosave and lands in `/plan/autosave`. Signed in: the button reads "Copy to My Plans" and the copy appears in `/plans`.
- [ ] A truncated, garbled or unknown-version link (`/share#v1.xxxx`, `/share#v9.x`, `/share`) gives a clear message, not a crash.
- [ ] Paste the link into Slack/iMessage: the plan data is in the `#` fragment and never reaches the server, so the unfurl shows only the page title ("Shared plan snapshot | planu.mn").

## 5. Export

- [ ] "Export PDF" downloads a `.pdf` that opens; terms, credits, placeholders and "data through" text are right; a long plan (8+ terms) paginates cleanly; a plan with no courses does not break.
- [ ] Course titles with accents or `&` render.
- [ ] Transcript import (`/plan/import`): upload a real transcript; wrong file type and an oversized file give an error; the same file twice works.

## 6. Search and preview

- [ ] Search by code (`csci 2041`), by title words, by partial code (`csci 20`); empty and no-result states read well.
- [ ] Filters (the icon beside search): department, level, Lib Ed, term offered; clear them; counts make sense.
- [ ] Arrow keys move through results; Enter selects; results are not hidden behind the semester grid.
- [ ] Click a course card: preview dialog shows title, credits, description, prerequisites, offered terms, grade distribution if present; Esc and click-outside close it; "Add" from the preview works.
- [ ] A cross-listed course, a variable-credit course and a course with no description each look sane.

## 7. Requirements rail

- [ ] Add a popular major (CSCI, Math, Psych, Accounting) and a minor. Headings, groups and counts load; the rail's "in plan means planned, not passed" note is visible. "Not a degree audit" wording appears in the Plan check popover (next to the credit pill) and in the PDF.
- [ ] Adding a course ticks the matching requirement; removing it unticks. Locked and placeholder courses count as designed.
- [ ] Courses that fit two groups: no double counting surprises.
- [ ] Lib Ed section: designations match One Stop for three courses you know.
- [ ] Remove a program: its section goes, plan courses stay. Programs with no data show a clear message.
- [ ] Autofill and unlock hints (prerequisites) behave; nothing offers a course before its prerequisite without a flag.
- [ ] Catalog updates dialog opens and its date matches the "data through" constant.

## 8. Mobile (375 px, a real phone if you can)

- [ ] No horizontal page scroll on `/`, `/plan/new`, `/plans`, `/auth`, `/share`, `/info/*`.
- [ ] Toolbar buttons (Export, Catalog updates, Share, Autofill, View, credit total) are all reachable (known: #147).
- [ ] Rail opens and closes; add a program and a course from it without drag; semesters scroll and cards are tappable.
- [ ] Search opens, results are tappable, keyboard does not cover the field; filters usable.
- [ ] Preview dialog fits the screen and closes; share dialog link is selectable.
- [ ] Rotate to landscape and back; pinch zoom is not disabled.

## 9. Error pages

- [ ] `/nope` shows the 404 with a link home (also signed in).
- [ ] `/info/error-check`, `/plan/error-check` and `/info/error-check/server` show the error page with a reference; "Try again" recovers; a `[planumn:error]` line with that reference appears in the host's logs (`error-reporting.md`): Workers logs / observability in the Cloudflare dashboard on the Worker (Vercel logs only while Vercel still serves).
- [ ] The error page is readable in dark mode and at 375 px.
- [ ] A bad plan id `/plan/not-a-uuid` and a plan you do not own show a clear not-found, not a spinner.
- [ ] Break the network mid-search: the app shows an error and recovers.

## 10. Info pages, theme and housekeeping

- [ ] `/info/privacy` wording is final (Phase Y); `/info/contact` mail link works.
- [ ] System / light / dark theme (account menu, then Settings; works signed out) persists across reload; no flash of the wrong theme. The View menu holds display settings only.
- [ ] Tab titles and favicon are right on every page; the old planu.mn URLs you care about redirect or 404 cleanly.
- [ ] Browsers: current Chrome, Safari (desktop and iOS), Firefox.
