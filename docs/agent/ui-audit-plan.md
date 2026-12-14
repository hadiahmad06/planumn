# UI audit plan: why Hadi keeps finding what our checks pass

> Written by **Hadi's Claude** (Claude Code, Opus 5.5), 2026-12-14.

Hadi asked for a full check of component hierarchy and scrolling after the current PRs land, built from the
pattern in the UI problems he reported, with survivor bias accounted for. This is that plan. It runs before
any new UI feature work.

## 1. What Hadi reported (Dec 9–14)

| # | Report | Merged checks it passed |
|---|---|---|
| 1 | `/plan` pages scroll past their end (#223); again at 375 px from an sr-only label in the APAS table (#242) | a11y specs, layout-shift spec, two reviewers each time |
| 2 | Scrolling hides the plan header (#246) | every editor spec |
| 3 | Prior credit is a tall column that wastes space (#244) | B18 review |
| 4 | Years can't be hidden; rail programs can't be collapsed (#244, #246) | — |
| 5 | Course preview too big; instructor grades too much inline (#245) | preview a11y specs |
| 6 | FALL / SPRING / SUMMER markers too small in the one-year-per-column view | — |
| 7 | View menu has no light/dark setting | — |
| 8 | Only a semester's title selects it; no hover cue | — |
| 9 | Registered (Spring 2027) courses read "taken" | APAS import review |
| 10 | Prior credit shown as "Summer 2022" (#243) | B18 review, APAS import review |
| 11 | Import page: "26 course codes found (e.g. "CSCI 2041" counted once)" (#242) | import review |
| 12 | Extension: logo missing, step lines through the circles (#203) | two UI reviews with screenshots |
| 13 | Useful features behind small links; plain buttons (#207–#212) | — |

## 2. The pattern

Every one of these passed tests and review because **our checks only ever looked at the states we build in,
and Hadi uses the app in the states a real student is in.**

| Our checks looked at | Hadi was in |
|---|---|
| An empty or 3-course "Smoke test plan" | 54 courses, 2 majors + honors, 5 academic years, 9 prior-credit items, placeholders, locked courses |
| The default view (years as rows) | One year per column, hidden seasons, collapsed years |
| Light mode, sometimes dark | Dark mode |
| The first screenful, scroll position 0 | Scrolled halfway down a long plan |
| Present terms only, or the past | Past, current (in progress) and future (registered) terms in one plan |
| "Does the PR do what its spec says?" | "Is this the right size, weight and place? Can I tell what's clickable?" |
| Text read in the source | Text read in context, in a state the author didn't picture |

The reports fall into seven kinds. Each kind becomes a check below:

- **A. Escaping and overflow:** an element leaves its container (sr-only, absolute) and grows the page (#1).
- **B. Lost on scroll:** controls a user needs stop being reachable after scrolling (#2).
- **C. Weight and size:** visual weight doesn't match importance: tiny structural labels, huge secondary
  panels, important features as small links, too much shown by default (#3, #5, #6, #13).
- **D. No way to reduce:** long lists or big regions with no collapse/hide (#4).
- **E. Affordance:** a thing is clickable but doesn't look it, or its hit area is smaller than the box it
  draws (#8, #13).
- **F. True in one state, false in another:** copy or labels written for one state and shown in others
  (#9, #10), and developer text shown to users (#11).
- **G. Settings parity:** a setting exists, but not where users look for it (#7).
- Plus **H. Rendered detail**: things that only show in pixels, not in the DOM (#12).

## 3. Survivor bias

Hadi's reports are the problems that survived to a place he happened to look, so they are a biased sample:

1. **Places he hasn't looked are not clean, only unvisited.** The audit enumerates every route, every
   editor panel and every View setting combination, instead of re-checking the areas he complained about.
2. **Every fix so far fixed the instance, not the kind.** The sr-only escape happened twice (#223, #242).
   For each kind in §2, the audit searches for every instance in the code, not just the one reported.
3. **Our own QA passes found nothing because they looked where nothing could be found.** Four QA passes said
   "nothing more reproducible" while all of the above was live. So "no findings" from a pass that only used
   small plans and the default view is not evidence, and the audit has to prove its coverage (§5).
4. **Reviewers approved because they checked the spec, not the result.** Every report above had two
   approvals. The audit changes the review process too (§6), or the next batch of UI PRs reintroduces the
   same kinds.

## 4. The test bed

One synthetic fixture shaped like a real heavy plan (never real student data): 2 majors (EE B.E.E. and
CS B.S.) plus an unmatched program, 5 academic years, 54 courses with past, in-progress (current term) and
registered (next term) courses, 9 prior-credit items including 3 placeholders, locked courses, a slot, a long
title, an APAS comparison loaded, and Lib Ed coverage partly met.

Every check runs on the matrix:

- **Plans:** empty, the 3-course smoke plan, and the heavy fixture.
- **Views:** years as rows; one year per column (inverted); seasons; summers hidden; past years hidden or
  collapsed; completed requirements hidden.
- **Theme:** light, dark.
- **Widths:** 375, 768, 1024, 1280, 1920.
- **Scroll:** top, middle, bottom of the page, and of the rail.
- **Who:** signed out (browser plan), signed in (fake Supabase), shared read-only view.

## 5. The checks

Automated detectors run on every cell of the matrix, in one Playwright script (`e2e/ui-audit/`, kept as a
reusable spec so later PRs can run it):

| Kind | Detector |
|---|---|
| A | `document.documentElement.scrollWidth > innerWidth`, or scrollHeight past the last content: name the element whose box ends furthest out. Every `position: absolute/fixed` element whose box is outside its nearest `overflow` ancestor. |
| B | After scrolling to middle and bottom: the plan title, Autofill, Plan check, requirements count, View and the account menu are in the viewport or one tap away (in "More"). Open each popover and menu at each scroll position: `elementFromPoint` at its centre and corners is the popover itself (nothing sticky on top), and it isn't cut off by the viewport. |
| C | Font size of structural labels (term names, year headings, column headers, section headings) ≥ 12 px and ≥ the size of the content under them; headings larger than body. Default-open panels taller than 40% of the viewport are listed for judgement. Primary actions are buttons, not links under 14 px. |
| D | Any list or region taller than 1.5 viewports at the heavy fixture with no collapse, hide, filter or paging control is listed. |
| E | Every element with a click handler or `cursor: pointer`: it has a hover or focus style change; its hit area covers the box it draws (a drawn box larger than its clickable child is flagged); targets ≥ 24 px. |
| F | Every user-visible string (a source scan of JSX text and template literals in `src/features`, `src/app`, `extension/src`) is listed with the states it can appear in. A reviewer marks each one true or false in each state: past/current/future term, prior credit, imported, signed out/in, one/many programs, one/many reports. Strings that read like developer output (counts of internals, ids, "e.g." examples, raw codes) are flagged. |
| G | List every setting (View menu, account menu, display settings store, theme toggle, extension popup) and every place a user would look for it; missing ones are flagged. |
| H | Screenshots of every cell for the human-eye pass (below). |

**Human-eye pass:** four auditors, one area each (plan editor; requirements rail and its tools; course
preview, search and course details; My Plans, import, sharing, home and info pages, extension UI). Each
looks at its screenshots at 2× and answers, per screen: what is the most important thing here, and is it the
most visible? What would a student try to click that isn't clickable, or miss that is? What is hidden that
they need? What text is wrong in this state? Each finding needs a screenshot cell (plan, view, theme, width,
scroll) that reproduces it.

**Coverage proof:** each auditor reports the matrix cells they looked at. A pass that reports "nothing found"
must list them; a cell nobody looked at is a gap, not a pass.

## 6. Process changes after the audit

- Reviewer B on any UI PR renders the **heavy fixture**, in **dark mode**, in the **inverted view**, at **375
  and 1280**, **scrolled to the middle**, besides the PR's own case.
- Reviewer B answers the human-eye questions above for the changed screen, not only "does it match the spec".
- Any fix for one instance of a §2 kind includes a search for the other instances and either fixes them or
  lists them in the PR.
- Every new status label or message names, in its PR, each state it can appear in.
- The audit script (`e2e/ui-audit/`) runs in CI as a separate, non-blocking job at first; detectors that are
  stable become blocking.

## 7. Output

- One GitHub issue per finding, labelled by kind (A–H), with the reproducing cell and a screenshot.
- Findings are grouped into PRs by component, not by kind, so each component changes once. Each PR follows
  the usual loop (two reviewers, green CI) and the §6 review rules.
- A summary for Hadi: findings per kind, what was fixed, what needs his call (anything that's a design
  choice, not a defect), and the coverage table.
