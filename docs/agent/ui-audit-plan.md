# UI audit plan: why Hadi keeps finding what our checks pass

> Written by **Hadi's Claude** (Claude Code, Opus 5.5), 2026-12-14. Revised the same day after both #247 reviews.

Hadi asked for a full check of component hierarchy and scrolling once the current PRs land, built from the
pattern in the UI problems he reported, with survivor bias accounted for. This is that plan. It runs before
any new UI feature work.

## 1. What Hadi reported (Dec 9–14)

PR numbers are the fix, or the PR in progress when this was written (open: #244, #246).

| # | Report | Fix | Checks it had passed |
|---|---|---|---|
| 1 | `/plan` pages scroll past their end (sr-only rail labels escaped the scroller) | #223 | a11y and layout-shift specs, two reviewers |
| 1b | Same kind again: the page was 422 px wide at 375 px (sr-only "No grade yet" escaped the APAS course table), found by a #242 reviewer | #242 (commit 39cc7e8) | introduced by #240, which had two reviewers |
| 2 | Scrolling hides the plan header | #246 (open) | every editor spec |
| 3 | Prior credit is a tall column that wastes space | #244 (open) | B18 review |
| 4 | Years can't be hidden; rail programs can't be collapsed | #244, #246 (open) | — |
| 5 | Course preview too big; instructor grades too much inline | #245 | preview a11y specs |
| 6 | FALL / SPRING / SUMMER markers too small in the one-year-per-column view | queued | — |
| 7 | View menu has no light/dark setting | queued | — |
| 8 | Only a semester's title selects it; no hover cue | queued | — |
| 9 | Registered (Spring 2027) courses read "taken" | queued | APAS import review |
| 10 | Prior credit shown as "Summer 2022" | #243 | B18 review, APAS import review |
| 11 | Import page: "26 course codes found (e.g. "CSCI 2041" counted once)" | #242 | import review |
| 12 | Extension: logo missing, step lines through the circles | #203 | two UI reviews with screenshots |
| 13 | Useful features behind small links; plain buttons | #207, #209, #211, #212 (#212 replaced #210, closed unmerged) | — |

## 2. The pattern, and where it stops

Most of these passed tests and review because **our checks only looked at the states we build in, and Hadi
uses the app in the states a real student is in**:

| Our checks looked at | Hadi was in |
|---|---|
| An empty or 3-course "Smoke test plan" | 54 courses, 2 majors + honors, 5 academic years, 9 prior-credit items, placeholders, locked courses |
| The default view (years as rows) | One year per column, collapsed years |
| Light mode, sometimes dark | Dark mode |
| The first screenful, scroll position 0 | Scrolled halfway down a long plan |
| Present or past terms | Past, current (in progress) and future (registered) terms in one plan |
| Text read in the source | Text read in context, in a state the author didn't picture |

That explains #1, #1b, #2, #6, #8, #9, #10 and #11 directly, and #3 and #5 in part (they only hurt with a
heavy plan). It does **not** explain everything. #3, #5, #7, #12 and #13 are also **design judgements**: the
right size of a panel, where a setting belongs, whether a feature deserves a button, whether an icon is
drawn right. No detector can prove those; the audit can surface candidates, and Hadi decides them.

The reports fall into these kinds; each becomes a check in §5:

- **A. Escaping and overflow:** an element leaves its container (sr-only, absolute) and grows the page (#1, #1b).
- **B. Lost on scroll:** controls a user needs stop being reachable after scrolling (#2).
- **C. Weight and size:** visual weight doesn't match importance (#3, #5, #6, #13). *Judgement; candidates only.*
- **D. No way to reduce:** long lists or regions with no collapse/hide (#4).
- **E. Affordance:** clickable but doesn't look it, or the hit area is smaller than the box drawn (#8, #13).
- **F. True in one state, false in another:** copy written for one state and shown in others (#9, #10), and
  developer text shown to users (#11).
- **G. Settings parity:** a setting exists, but not where users look (#7). *Judgement.*
- **H. Rendered detail:** only visible in pixels, not in the DOM (#12). *Judgement.*

## 3. Survivor bias

Hadi's reports are the problems that survived to a place he happened to look, so they are a biased sample:

1. **Unvisited is not clean.** The audit enumerates every route, editor panel and View setting, rather than
   re-checking the areas he complained about.
2. **We fixed instances, not kinds.** The sr-only escape happened twice (#1, #1b) because #223 fixed one
   label. For every kind, the audit searches the code for all instances.
3. **"Nothing found" was not evidence.** Our earlier QA passes (QA pass 4 and the browser-plans pass, see the
   #16 status board) each ended with no further reproducible findings while everything above was live,
   because they used small plans in the default view. So a pass now has to show its coverage (§5), and the
   detectors have to show they can fail (§5, back-tests and canaries).
4. **Reviewers checked the spec, not the result.** Every report above had two approvals. §6 changes the
   review rules and enforces them in CI, or the next batch of UI PRs reintroduces the same kinds.
5. **Detectors only find kinds we already know.** Each auditor also spends an unscripted session using the
   app as a student would (§5), to catch kinds nobody has reported yet.
6. **One fixture is itself a sample.** A second heavy fixture with a different major set and catalog year
   is part of the test bed.

## 4. The test bed

**Step 0 (prerequisites, built first):**

- **Heavy fixture 1** (synthetic, shaped like Hadi's plan, never real data): EE B.E.E. + CS B.S. + an
  unmatched program, 5 academic years, ~54 courses with past, in-progress (current term) and registered (next
  term) courses, 9 prior-credit items including 3 placeholders, locked courses, a slot, a very long title, an
  APAS comparison loaded, Lib Ed partly met.
- **Heavy fixture 2:** a different college and major set (e.g. CLA: a B.A. major + a minor), an older catalog
  year, transfer credit, a semester abroad, hidden summers.
- **Signed-in stub:** a fake Supabase HTTP server as an e2e helper (one was built by hand for the #230
  review: `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:<port>`, `sb-127-auth-token` cookie, app opened on
  `localhost`). It runs in its own e2e project; the main e2e job still refuses a Supabase-enabled build.
- The shared read-only view already exists (`/share#v1…` from the Share button) and needs no stub.

**Axes.** Views are combinable toggles, not one axis: layout (years as rows / one year per column / seasons),
summers hidden, past years hidden, completed requirements hidden. Others: plan (empty, smoke, heavy 1,
heavy 2); theme (light, dark); width (375, 768, 1024, 1280, 1920); who (signed out, signed in, shared);
interaction state (loading, error, empty, saving, offline); text stress (very long titles and program
names); input (keyboard only; touch with `hover: none`); preferences (reduced motion, 200 % zoom,
forced colors); first visit vs returning user (banners, onboarding, stored settings).

**Pruning.** The full cross product is over 1,600 cells before the new axes, which no one can review. So:

- **Detectors** run on a pairwise set (every pair of axis values appears in at least one cell; about 60–80
  cells with the new axes), plus a **mandatory edge set**: both heavy fixtures × dark × every layout × 375
  and 1280.
- **Scroll** is not a factor: every detector cell samples top, middle and bottom within one page load (page
  and rail).
- The empty and smoke plans run only at the default view.
- **Screenshots** for the human pass: the edge set, plus a random 10 % of the pairwise set with the random
  seed recorded, so the sample is reproducible.
- F and G run once, not per cell.

Detector time on this container (4 cores, 15 GB RAM) is estimated at under an hour; screenshots at 2× under
1 GB, deleted after the findings are filed.

## 5. The checks

Detectors live in `e2e/ui-audit/` as a reusable Playwright project.

| Kind | Detector |
|---|---|
| A | `scrollWidth > innerWidth`, or scrollHeight past the last content: name the element whose box ends furthest out. For every element with `position: absolute`, walk its `offsetParent`; flag it when that containing block lies outside its nearest ancestor with non-visible overflow (the #223 shape). Skip `position: fixed`. |
| B | At top, middle and bottom: the plan title, Autofill, Plan check, the requirements count, View and the account menu are in the viewport or one tap away (in "More"). Open each popover and menu: at its centre and corners, clamped to the viewport, `elementFromPoint` is inside it (`popover.contains(hit)`), and it isn't cut off. |
| C | *Candidates for judgement:* structural labels (term names, year and column headings, section headings) under 12 px or smaller than the content under them; default-open panels taller than 40 % of the viewport; primary actions rendered as links under 14 px. |
| D | *Candidates:* lists or regions taller than 1.5 viewports at the heavy fixtures with no collapse, hide, filter or paging control. |
| E | Clickable candidates come from `cursor: pointer`, roles (`button`, `link`, `tab`, `menuitem`…), `<a>`/`<button>`/`<summary>`, plus a CDP `DOMDebugger.getEventListeners` pass for click handlers on other elements. Each must change style on hover or focus (style diff on a subset of cells), have a hit area covering the box it draws, and be ≥ 24 px (≥ 44 px on touch cells). |
| F | A TypeScript-API scan of JSX text and string literals in `src/features`, `src/app`, `extension/src` (about 210 files), ignoring `className`, `aria-*` ids, test ids, keys and URLs. Output: one row per user-visible string with the states it can appear in. **Reader:** one auditor marks each row true/false for past, current and future terms, prior credit, imported, signed out/in, one/many programs, one/many reports. Rows that read like developer output (internal counts, ids, "e.g." examples, raw codes) are flagged. |
| G | A list of every setting (View menu, account menu, display-settings store, theme toggle, extension popup) and every place a user would look for it; gaps go to Hadi. |
| H | Screenshots for the human pass. |
| + | **axe-core** on every detector cell (contrast, names, roles; forced-colors and 200 % zoom cells included); a **keyboard walk** per page (Tab through everything: no trap, visible focus, Escape closes what opened, focus returns). |

**Detectors must show they can fail.**
- **Back-tests:** each detector runs on the commit before the fix for its reports (A on the parent of #223
  and on #240's merge; B on `v2/main` before #246; F on the parents of #242 and #243) and must flag them.
- **Canaries:** one deliberately seeded defect per kind in a test-only page, so a detector that silently
  stops matching fails CI.

**Human pass:** four auditors, one area each (plan editor; requirements rail and tools; course preview,
search and details; My Plans, import, sharing, home and info pages, and the extension UI). Per screenshot:
what is the most important thing here, and is it the most visible? What would a student try to click that
isn't clickable, or miss that is? What is hidden that they need? What text is wrong in this state? Each
finding names the cell that reproduces it.

**Unscripted session:** each auditor also spends 30 minutes using the app as a student would, with heavy
fixture 2, to find kinds nobody has reported.

**Coverage proof:** each auditor reports the cells they looked at. A pass that reports "nothing found" must
list them; a cell nobody looked at is a gap, not a pass.

## 6. Process changes after the audit

- A UI PR template (`.github/pull_request_template.md`) with required fields: the states each new label can
  appear in; screenshots of the edge set (heavy fixture, dark, inverted layout, 375 and 1280, scrolled to the
  middle); and other instances of the same kind, fixed or listed.
- A CI step fails a PR that touches `src/features/**/*.tsx`, `src/app/**` or `extension/src/**` when those
  template fields are empty.
- Reviewer B answers the human-pass questions for the changed screen, not only "does it match the spec".
- The audit project runs as its own CI job, separate from `e2e`, non-blocking at first. A detector becomes
  blocking once it has passed its back-tests and canaries and run five times on `v2/main` without a false
  positive.

## 7. Order of work and output

1. Step 0: fixtures, signed-in stub.
2. Detectors and canaries; back-tests against the old commits.
3. Detector run on the pairwise and edge sets; F and G once.
4. Human pass on the sampled screenshots, then the unscripted sessions.
5. One GitHub issue per finding, labelled by kind, with the reproducing cell and a screenshot. Judgement
   items (C, G, H and anything design) are grouped into one issue for Hadi with a recommendation each.
6. Fix PRs grouped by component (so each component changes once), with the usual two reviewers, green CI and
   the §6 rules.
7. A summary for Hadi: findings per kind, what was fixed, the judgement calls he needs to make, and the
   coverage table.

## 8. Step 0 status

> Written by **Hadi's Claude** (Claude Code, Sonnet 5.5), 2026-12-14.

Step 0 (§4) is built. No product UI changed. Everything is under `e2e/ui-audit/`, plus a gated block in `playwright.config.ts`.

**What exists**

- `e2e/ui-audit/fixtures.ts`: `heavy1()` and `heavy2()` (synthetic plans, no student data), `openHeavy(page, fixture)`, `stubHeavy`.
  - Heavy 1: EE B.E.E. + CS B.S. + Mathematics Minor (no definition on file, so its program request answers 404: the "unmatched" program), 5 academic years, 54 planned courses, prior credit of 6 courses + 3 placeholders, 2 slots in future terms, locked courses in past, current, registered and future terms, a 193-character title, Lib Ed designations on 7 courses.
  - Heavy 2: Chicano-Latino Studies B.A. + Creative Writing minor (CLA), a plan that started three years ago, transfer credit (5 courses + 3 placeholders), an "abroad" semester with placeholders, summers hidden in the View settings (two summer courses are planned anyway).
  - Terms are computed from today with `currentTerm` / `nextTerm`, so "in progress" and "registered" never go stale.
  - Program definitions are the committed `src/server/programs/__fixtures__` responses through `normalizeProgram` (`e2e/ui-audit/programs.ts`, resolving courses against `data/catalog.db` with `node:sqlite`). Every seeded course id comes from them and is filtered to catalog rows with a title and credits, so the real `/api/courses` route renders each card; no course stubs were needed.
- `e2e/ui-audit/supabaseStub.ts`: the fake Supabase server (auth user/refresh/logout/JWKS and `plans_v2` select, insert, update, delete, plus `now_plus_30_days`), `sessionCookie()` (`sb-127-auth-token`), and `stubAdmin` for tests to reset and read it over HTTP. `globalSetup.ts` starts it.
- `e2e/ui-audit/heavy.spec.ts` (project `ui-audit`) and `signedIn.spec.ts` (project `signed-in`): one smoke spec per fixture, and one for the signed-in My Plans list and opening a plan.

**How to run** (from a worktree with `node_modules`; every command sets `E2E_UI_AUDIT=1`, which adds the two projects and starts the stub on `E2E_SUPABASE_STUB_PORT`, default 3811)

- Heavy fixtures, plain build (no Supabase): `npx next build --webpack`, `next start -p 3699`, then `E2E_UI_AUDIT=1 E2E_BASE_URL=http://localhost:3699 npx playwright test --project=ui-audit`.
- Signed-in, its own build: `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3811 NEXT_PUBLIC_SUPABASE_ANON_KEY=e2e-stub-anon-key npx next build --webpack`, start it the same way, then `E2E_UI_AUDIT=1 E2E_BASE_URL=http://localhost:3699 npx playwright test --project=signed-in`. The app must be opened on `localhost`. Without `E2E_BASE_URL`, `E2E_SIGNED_IN_BUILD=1` makes the webServer build and serve it with those variables.

**CI.** Unchanged. The two projects exist only when `E2E_UI_AUDIT=1`, which CI does not set, so `npm run e2e` still runs `desktop` and `mobile` against a build without Supabase, and the Supabase guard in `e2e/fixtures.ts` still refuses a Supabase-enabled build (checked against the signed-in build). Adding a CI job for `ui-audit` and `signed-in` is later work (§6).

**Not done: an APAS comparison.** Imported audits are held in memory only (`importedAudit.ts`) and `/plan/apas` is behind `NEXT_PUBLIC_APAS_IMPORT`, which is off in production builds, so it cannot be seeded in the build these suites use. Seeding one offline needs a build with that flag on and a stand-in for the extension's `postMessage` bridge (`protocol.ts`) that feeds `e2e`'s `apas-audit-fake.html` through `/plan/apas` into the editor in the same page session. Left for the detector step, where it matters for the "APAS says" lines.

**Other limits.** The app has no catalog-year field; heavy 2's "older catalog year" is an earlier start, with current program definitions. The signed-in stub covers what the plan pages call, not account deletion or the sign-in form.

## 9. Detector status (F, G)

> Written by **Hadi's Claude** (Claude Code, Sonnet 5.5), 2026-12-14.

The two static checks (they run once, not per cell). Code in `e2e/ui-audit/static/`, canary in `e2e/ui-audit/canaries/`, output in `e2e/ui-audit/out/` (git-ignored). No dependencies added; the TypeScript compiler API that is already installed does the parsing, and the scripts run with plain `node --experimental-strip-types` (Node 22; `tsx` is not installed).

**Run**

```
node --experimental-strip-types e2e/ui-audit/static/strings.ts          # out/strings.csv, strings.json
node --experimental-strip-types e2e/ui-audit/static/strings-review.ts   # out/strings-matrix.csv, strings.md, findings-F.json, findings-F.md
node --experimental-strip-types e2e/ui-audit/static/settings.ts         # out/settings-G.md, findings-G.json
node --experimental-strip-types e2e/ui-audit/static/backtest.ts <scratch dir>   # the back-tests below
```

**F, scan.** 1,478 strings in 152 files (222 files scanned: `src/features`, `src/app`, `extension/src`, plus `src/domain`, which the plan does not list but which holds the wording modules the UI renders, such as `lockWording.ts` and the term labels). Recognised as user-visible: JSX text, literals in rendering attributes (`aria-label`, `title`, `placeholder`, `alt`, `label`, `description`, ...), literals inside JSX `{…}`, arguments of `announce*`/`setError`/`setMessage`/`prompt`, `new Error(…)` messages, UI-ish object keys (`label`, `title`, `message`, `detail`, ...), computed text (`{label}`, `{termLabel(t)}`: recorded as an expression, with where an identifier comes from, in the `src` column), and a lower-confidence "prose" tier (any other literal that reads like a sentence). Each row has the file:line, the string with `${…}` placeholders, the component, the guards around it, and guessed states.

**F, reader.** One pass through every row (Hadi's Claude, as the reader). Each row has a mark per state (past, current and future term, prior credit, imported, signed out/in, one/many programs, one/many reports): `T` read true, `F` false, `NA` not shown in that state. The default marks come from the heuristics (an unguarded string is `T` everywhere; a guarded one only in the states its guard names); the rows I found wrong, or developer-facing, carry the `F` marks and a finding. Verdicts are in `strings-review.ts` (`VERDICTS`, keyed by file and a text fragment so line numbers can drift; `CLEARED` lists rule hits I read in context and cleared, with the reason). Result at this commit: 3 defects and 29 candidates (the PR body lists them). The reader pass is a person's read of a table, not a proof: a string built from several pieces in different files, or text from data (UMN catalog descriptions, requirement text), is not in the scan.

**G.** `settings.ts` holds the inventory as data (14 settings, each with where it lives, whether it persists, every place it can be changed, and the places a student would also look). It checks what can be checked: every field of the display-settings store has a setter that a component calls (none is store-only), each named place still contains its label (so a stale inventory fails loudly), and the two non-persisting toggles are still `useState`. 18 candidate findings (judgement for Hadi, none a defect).

**Back-tests** (rules only; reader verdicts are not used, since they were written at one commit):

| report | commit scanned | rule | result |
|---|---|---|---|
| #11 (#242), "26 course codes found (e.g. …)" | `137511e`, the parent of #242's merge `0c30a40` | `dev-count-example` | **flagged**: `ApasImport.tsx:415` `${c.courseCodes} course codes found (e.g. "CSCI 2041" counted once).` |
| #10 (#243), prior credit shown as "Summer 2022" | `0c30a40`, the parent of #243's merge `a4101dc` | `term-label-prior` | **flagged**, 23 rows: every place that names a plan semester with `termLabel()` (`SemesterColumn` heading and menus, `AddToSemesterButton`, `courseActions`, `moveCourse`, `PlaceholderDialog`, `RegistrationDialog`, `SharedPlan`, `SearchBox`, `HealthPanel`) |
| both | `a7bcd09` (v2/main now) | the same two rules | no hits, as expected |

The second back-test needed more than the string scan. The semester heading is computed (`{label}`, from `const label = termLabel(semester.index)`), so the string is not in any source file; what the scan sees is the call and the placeholder's source, which is why the scan records `src` for identifiers and lists computed text. The scan alone would not know that `termLabel()` is wrong for a semester that can be prior credit. That knowledge (a prior-credit semester stores a placeholder term code) is the reader's, and is encoded as the `term-label-prior` rule. A different mistake of the same kind (a label built from data in another module) would still need a person who knows the model.

**Canary.** `e2e/ui-audit/canaries/strings-canary.tsx` (never imported or rendered) seeds a developer-output string, a state-false string (`Locked (taken)` under an `isFuture` guard) and a `termLabel()` plan-semester label, plus a className, a test id and a console message that must be ignored. `strings.test.ts` runs in `npm run check` (`vitest.config.ts` now also includes `e2e/ui-audit/static/**/*.test.ts`) and fails if the scan stops extracting them or the rules stop flagging them. `settings.test.ts` checks the store is still read.

**Limits.** Strings assembled across modules, text from data, text in `src/server` and `src/components/ui` are not scanned. The state guesses are heuristic. G's "places a student would look" is a judgement: each gap says why. Nothing here is run by CI beyond the two tests.

## 10. Detector status (C, D, axe, keyboard)

> Written by **Hadi's Claude** (Claude Code, Sonnet 5.5), 2026-12-14.

Modules: `e2e/ui-audit/detectors/{c,d,axe,keyboard}.ts`, each `export const detector: Detector`; shared in-page helpers in `detectors/domHelpers.ts`. `keyboard.ts` also exports `walkKeyboard`, and returns nothing on touch cells. C and D produce `candidate` findings, axe and keyboard `defect`. axe-core is a **transitive** dependency (4.14, injected from `node_modules`), not a direct one; nothing was added to `package.json`.

**Canaries** (`e2e/ui-audit/canaries/*.html`, loaded with `page.setContent`, checked by `detectors.canaries.spec.ts` in the `ui-audit` project, no server needed). All pass: C flags the 10px heading and the 70%-viewport open panel; D flags the 3000px list; axe flags the low-contrast button (`color-contrast`); keyboard flags the focus trap, the `outline:none` button, a button under a fixed header, and both popover failures (Escape does not close; Escape closes but focus is lost). The clean control (`clean.html`) draws no finding from any of the four, and the touch skip is tested.

**Back-tests** (old commits built in a separate worktree, run through `detectors.harness.spec.ts` against `E2E_BASE_URL`):
- C on the parent of #253 (6cbf6bf, seasons layout, 1280, dark and light): flagged the FALL / SPRING / SUMMER labels as "Section label ... 11px, under 12px and smaller than the 14px content under it" (one deduplicated row, x3). Pass.
- axe and keyboard on the parent of #254 (83b57b2, years layout, 375 and 1280): **not caught as such.** Neither looks for `aria-disabled` or a missing lock state, and the keyboard walk reported nothing there (Tab reaches the locked cards, they have a focus ring). axe did flag every course card with `label-content-name-mismatch` (visible text not in the accessible name), but that rule fires the same way on current main, so it is not specific to #254 and does not name the lock state. A rule for "aria-disabled on something that still takes focus" or for lock state in the name would need to be added.

**Known limits.** C's "smaller than the content under it" compares with the dominant text size nearby and is noisy by design (candidates). D found nothing at heavy fixture 1: every tall region has a collapse or filter control beside it (leniency: any control in the parent or grandparent's children counts). The keyboard "covered" check flags a course card whose warning icon button sits over its centre (likely a false positive: an intentional overlay). Escape is tested for the first two openers of each kind only, and only for `aria-haspopup` triggers or anything that opens a menu, dialog or popper; disclosure buttons (`aria-expanded` only) are skipped. The walk is capped at 400 stops (`AUDIT_KEYBOARD_CAP`). The harness is superseded by the cell runner.

## 11. Detector status (runner, A, B, E)

> Written by **Hadi's Claude** (Claude Code, Sonnet 5.5), 2026-12-14.

Built in `e2e/ui-audit/`: the cell runner (`cells.ts`, `run.spec.ts`, `aggregate.ts`) and detectors A, B and E (`detectors/{a,b,e}.ts`, helpers in `pageUtil.ts`). The runner imports every `detectors/*.ts` dynamically (default export, or `detect`), so other detectors plug in. The `ui-audit` project now matches every spec in `e2e/ui-audit/` except `signedIn.spec.ts`; it is still added only by `E2E_UI_AUDIT=1`, so CI is unchanged.

**Cells.** `cells.ts` generates the pairwise set with a seeded greedy all-pairs generator (default seed 20261214, `E2E_AUDIT_SEED`), over scenario (page + plan + who: 11 values), theme, width, layout, hide summers, hide past years, hide completed, touch, reduced motion, 200% zoom and forced colors. An axis that does not apply to a page (the View toggles on the home page) is not part of that page's pairs. Result: 56 pairwise cells covering 423 of 423 pairs, plus the 8-cell edge set (both heavy plans x dark x years/seasons x 375/1280) = 64 cells. 200% zoom is emulated with a half-size CSS viewport (not below 320 px) at deviceScaleFactor 2, which lays out and answers media queries as browser zoom does; text-only zoom is not covered. Touch cells use `hasTouch` (and `isMobile` up to 768 px). Signed-in cells need the signed-in build (`E2E_AUDIT_SIGNED_IN=1`); against the plain build they are skipped with that reason recorded, so a full run is two passes over the same `out/cells`.

**Run.** `E2E_UI_AUDIT=1 E2E_BASE_URL=<server> PW_CHROMIUM_PATH=... npx playwright test --project=ui-audit --trace off run.spec` (add `E2E_AUDIT_SIGNED_IN=1` against the signed-in build). Output (git-ignored): `out/findings.json`, `out/summary.md` (grouped by kind, then by deduplicated summary, with the cells), `out/cells/<id>.json`, and kind-H screenshots in `out/shots/` for the edge set and a seeded 10% of the pairwise set. Findings are stamped with the scroll position (top, middle, bottom of the page and of the rail).

| Detector | Canary (`canaryABE.spec.ts`, pages in `canaries/`) | Back-test |
|---|---|---|
| A | Pass: flags the sideways scroll, the scroll past the last content and the escaping absolute `sr-only` element; the clean control has no findings | Pass on all three (below) |
| B | Pass: flags a popover covered by a fixed bar and controls that scroll away; the clean control (sticky header, popover above it) has no findings | Pass |
| E | Pass: flags a pointer-cursor `div` that is not interactive, a 16 px button and a button with no hover or focus change; the clean control has no findings | Not required by the plan (no E report maps to an old commit) |

Back-tests (old commits built with `next build --webpack` in a separate worktree and served; the detectors run from this tree via `E2E_BASE_URL`; `backtest.spec.ts`, only with `E2E_BACKTEST=223|240|252`):

- **A on the parent of #223 (`098b8a3^`, 2797998):** flagged. The page scrolls 2,740 px past its last content (scrollHeight 3540 at 800 px high) with the culprit `span.sr-only`, plus defects for the `sr-only` spans and `p.sr-only[role=status]` whose containing block is the body, outside the rail's `aside.overflow-y-auto`.
- **A on #240's merge (`a559d9e`):** flagged. #242's description does not mention the overflow; its commit 39cc7e8 ("contain sr-only text") does: the table wrapper "is `relative`, so the sr-only 'No grade yet' text no longer widens the page at 375 px". The page is `/plan/apas` (not `/plan/import`), behind `NEXT_PUBLIC_APAS_IMPORT`, so this build was made with the flag on and a stand-in for the extension's `postMessage` bridge sends the fake APAS report. At 375 px the detector reports "The page scrolls sideways" with `scrollWidth` 422 and the culprit `span.sr-only`.
- **B on the parent of #252's header commit (`6cbf6bf^`, fa9e020):** flagged at 1280 and 375 px, scrolled to the bottom: plan title, Autofill, Plan check, requirements count and View are not in the viewport and not one tap away in More.

Notes on what the detectors do: React keeps its click handlers at the root, so E also reads `onClick` off each element's React props, besides the CDP `DOMDebugger.getEventListeners` pass; B opens each popover only after the control's centre is verified to hit the control; hit tests use corner points inside the popover's border radius (elementFromPoint follows rounded corners). Known limits: B does not drive the card "⋯" button (the card has a right-click menu, which is what it opens) and has no check for the focus-return behaviour (the keyboard walk's job); the Autofill/Plan check/View reachability rule counts the phone's More menu only for the requirements count and View, as the app does today.
