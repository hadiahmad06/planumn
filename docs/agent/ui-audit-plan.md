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
