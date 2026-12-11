# Plans saved in the browser (signed-out plan list)

> User-facing wording says "in your browser", not "this device" (Hadi, 2026-12-11). "Device plan" below is
> internal shorthand only.

> Written by **Hadi's Claude**, 2026-12-11. Design for Hadi's approval; no code yet.
> Hadi's direction: signed-out students get a full list of plans, sign-in becomes optional backup and sync,
> and it must be clear that plans aren't backed up **without** asking the student to acknowledge anything.
> No confirm buttons and no modals. Revised 2026-12-11 after Hadi's review:
> - toasts are fine if they show a visible timer;
> - a thin banner is fine if it has "Don't show this again" and an × button.

## Why

Today a signed-out student has exactly one plan per browser, stored under the `planumn:autosave:v1`
key. Every way of starting a plan therefore has to ask about overwriting it:
- `/plan/new`: "Keep your current autosave?";
- transcript import: a replace checkbox;
- APAS import: a replace checkbox;
- "Copy to browser autosave" on a share link.

Starting a second plan feels risky, and the overwrite prompt is the only reason those steps exist. Signing
in is the only way to have two plans, which is a lot to ask of someone trying the planner.

## What changes for the student

**Signed out**
- **New plans:** "Start a plan" always makes a new plan with its own URL, `/plan/local/<id>`. There is
  never an overwrite prompt.
- **Copies and imports:** transcript import, APAS import and "Copy this plan" on a share link each
  create a new plan. The replace checkboxes go away.
- **Reloads:** a reload always comes back to the same plan.
- **My Plans:** works signed out. It lists the plans on this device, with rename, duplicate and the
  recycle bin, in the same rows signed-in students see.
- **Files:** "Download plan file" (with the plan editor's export controls; on phones, in the More menu) and "Open a plan file" (My Plans) keep a copy outside the
  browser.

**Signing in**
- Nothing is uploaded automatically. If this device has plans, My Plans shows them under **In your
  browser**, each with a **Back up to your account** action, plus **Back up all** in the section header.
- These are ordinary buttons the student can ignore; nothing blocks the page.
- Not uploading automatically matters on shared and lab computers, where the plans in the browser
  may belong to someone else.
- A backed-up plan moves to the account: it's uploaded, then removed from the device, so there are
  never two diverging copies.

**Signed in**
- Unchanged: new plans go to the account (`/plan/<id>`) as today.

## Making "not backed up" clear without obstructing

Nothing needs a click to get past. The toast leaves by itself, and the banner can be ignored.

| Where | Cue |
|---|---|
| **Save status** under the plan title | Shows **"Saved in your browser"** with a small browser icon (today it says "Saved in this browser"). Account plans say **"Saved to your account"** with a cloud icon. The difference is visible on every edit. |
| **Title row** | A small neutral **"In your browser"** chip next to the plan title, not a warning colour. On hover or focus, a tooltip (the existing `InfoTip`) says: "Only saved in this browser. Clearing browser data or using another browser or device won't have it. Sign in to back it up." Nothing pops up by itself. |
| **My Plans, signed out** | The list is headed **"In your browser"** with the browser icon and one quiet caption: "Plans here aren't backed up. Download a plan file, or sign in to keep them in your account." |
| **Top bar, signed out with device plans** | The "Sign in" button reads **"Sign in to back up"**. Same button and same place: no modal, no badge. |
| **Plan file actions** | "Download plan file" sits next to "Export PDF", so a manual backup is one obvious click away. |

### Toast, once per new device plan

- **When:** a plan is first saved on the device, whether new, imported or copied from a share link.
- **Where:** bottom corner. On phones it sits above the plan's bottom edge, clear of the schedule.
- **Text:** "Saved in your browser. Sign in to back it up.", with "Sign in" as a link.
- **Timer:** a thin bar along the toast's bottom edge shrinks over about 6 seconds, then the toast goes.
  - It pauses while the pointer is over the toast or it has keyboard focus. That meets WCAG 2.2.1,
    timing adjustable.
  - It has an × to close early.
  - With reduced motion, the bar shrinks in one-second steps instead of a smooth animation, and the
    toast still leaves after the time.
  - On touch screens, which can't hover, tapping the toast body pauses the timer. It stays paused until
    the × is tapped; the bar shows as paused (stopped, at its current length).
  - If focus was inside the toast when it closes (× or timeout), focus moves to the plan heading.
- **Announced:** through a polite live region, without moving focus.
- **Not repeated:** it doesn't come back on reload or on later edits to that plan.

### Thin banner, in the editor for device plans

- **Shape:** one line, about 36px, at the top of the schedule area, under the plan header. It doesn't
  cover anything.
- **Colour (Hadi, 2026-12-11):** the accent colour, not neutral, so it stands out. Solid `--accent`
  (UMN maroon) with white text in light mode; in dark mode `--accent-soft` with `--accent` text, or
  whichever pair meets 4.5:1 contrast for text and 3:1 for the × and links' focus rings. Measured:
  white on `#811331` is 10.14:1; `#f2a4b8` on `#4b2937` is 6.45:1. The dark fill is only 1.35:1
  against the page, so in dark mode the banner gets a 1px `--accent` border. The rest of
  the cues stay neutral.
- **Text:** "This plan is only saved in your browser." with links to **Sign in to back up** and
  **Download plan file**.
- **Controls:** **Don't show this again** and an **×** button.
  - × hides it for this plan until the next visit, stored in sessionStorage.
  - "Don't show this again" hides it on every device plan in this browser, stored in localStorage.
  - Focus moves to the plan heading afterwards, so keyboard users aren't left on a removed button.
- **Mobile:** the links shorten to "Sign in" and "Download". The buttons stay at least 24px.
- **Persistence:** the chip and save-status cues stay even after the banner is turned off, so the
  information never disappears entirely.

**Not included, on purpose:**
- "I understand" checkboxes;
- modals before creating a plan;
- red or warning styling on the chip, save status or My Plans. Only the banner uses a strong colour.

Being stored on the device is a normal state, not an error.

## Storage

- **Where:** `localStorage`, which is synchronous and what autosave uses today. A plan is a few KB, so
  there are no quota concerns.
  - Index key: `planumn:plans:v1`, holding `[{ id, title, last_updated, deletion_scheduled_at }]`.
  - One key per plan: `planumn:plan:<id>`, holding the plan JSON, validated with `isPlan` as now.
- **IDs:** `local-<uuid>`, with `user_id: null`. The URL uses the bare uuid, `/plan/local/<uuid>`, so
  "local" isn't doubled; the route adds the prefix back. The `local-` prefix decides which repository a route
  uses, so `CloudPlanRepository` never sees a local id.
- **Repository:** `LocalPlanRepository` implements the whole `PlanRepository` contract.
  - `softDelete` uses a 30-day `deletion_scheduled_at` like the cloud recycle bin, with client time.
  - Expired plans are purged when the list loads.
- **Storage errors:** they still surface through the existing save-status error state. A failed save is
  never shown as saved.
- **Two tabs:** each tab listens for the `storage` event.
  - My Plans refreshes.
  - An open editor whose plan changed in another tab shows a new save-status state, "Changed in
    another tab", with a Reload link. `SaveStatus.tsx` has no such state today, and nothing listens
    for the `storage` event yet; PR 1 adds both. Nothing blocks the page. It uses its own polite
    live region, separate from the toast's.
  - Last write wins otherwise, as today.
- **Persistence:** call `navigator.storage.persist()` silently, only when
  `navigator.permissions.query({ name: "persistent-storage" })` isn't `"prompt"`.
  - Chrome decides without asking.
  - Firefox would show a permission prompt, which counts as obstruction, so skip it there.
- **Safari:** Safari can clear site storage after about 7 days without a visit. The tooltip copy says
  "Clearing browser data…" generally; we don't single out a browser.

## Migration and old URLs

- **Old autosave:** on first load, an existing `planumn:autosave:v1` plan (or the 2025 `plan` key)
  becomes the first device plan, keeping its title and contents. The old key is removed only after the
  new keys are written.
- **`/plan/autosave`:** redirects to the device's most recently edited plan, or to `/plan/new` if there
  is none, so bookmarks and the old "Resume browser autosave" links keep working.
- **`startLocalPlan` (#225):** becomes "create a device plan and go to its URL". The redirect behaviour
  from #225 carries over.

## What's out of scope

- **Syncing device plans across devices without an account.** That's what signing in is for.
- **Automatic upload on sign-in.** See "Signing in" above for why it's a button.

## Plan of work (3 PRs, each with two reviews and green CI)

1. **Device plans core:**
   - multi-plan `LocalPlanRepository` with tests;
   - the `/plan/local/<id>` route;
   - `/plan/new`, transcript import, APAS import and share-copy create new plans, with no prompts or
     replace checkboxes;
   - migration plus the `/plan/autosave` redirect;
   - save status says "Saved in your browser";
   - the `storage` listener and the "Changed in another tab" save-status state.
   - e2e: start two plans and both survive a reload; import adds a plan and doesn't replace one; the
     migration keeps an old autosave.
2. **My Plans and the cues:**
   - signed-out My Plans list (rename, duplicate, recycle bin, purge);
   - the "In your browser" chip and tooltip;
   - the timed toast and the thin banner with "Don't show this again" and ×;
   - "Sign in to back up";
   - the "In your browser" heading and caption;
   - download and open a plan file.
3. **Back up to account:**
   - per-plan and "Back up all" uploads, then the device copy is removed;
   - plan comparison for device plans;
   - the silent persistent-storage request.

## Questions for Hadi

Each has a default that work proceeds on unless you say otherwise.

1. **After backing up, remove the device copy?** Default: **yes**, so there are never two diverging
   copies.
2. **Recycle bin for device plans** (30 days, like account plans)? Default: **yes**.
3. **Signed-in students:** keep showing an "In your browser" section in My Plans until those plans are
   backed up or deleted? Default: **yes**.
4. **Plan file format:** a `.planumn.json` file holding the same plan JSON as storage. Default: **yes**.
5. **Chip wording:** settled by Hadi on 2026-12-11: user-facing text says "in your browser", never "this device".
   The tooltip carries the detail.
