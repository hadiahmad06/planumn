# planu.mn APAS import extension (B1 step 1)

> Written by **Ishaan's Claude** (Claude Code, Opus 5.5), 2026-10-27. Design: `docs/agent/apas-research.md` (#28).

Fetch and hand-off only. The extension opens APAS, lets the student sign in to UMN **themselves**, and when the student clicks **Send**, it hands the raw report page to their planu.mn tab. There's no parser yet (B1 step 2, which needs sample reports).

## Flow

```
planu.mn /plan/apas  ──postMessage──▶  bridge.js (content script, /plan/* only)
                                         │ runtime.sendMessage {kind:"start", nonce}
                                         ▼
                                       background.js ── tabs.create(umn.uachieve.com) ──▶ UMN SSO + Duo (extension sees nothing)
                                                                                           ▼
                                       background.js ◀── {kind:"report"} ── apas.js (content script, umn.uachieve.com only)
                                         │ checks: sender is the tab it opened · planu.mn tab still on /plan/*
                                         ▼                                     student clicks "Send this report"
bridge.js ──postMessage {report, nonce}──▶ planu.mn page (keeps it in memory only)
```

- **Files:** `src/protocol.js` (constants shared with `src/features/apas/protocol.ts`; a test keeps them in sync), `src/background.js`, `src/bridge.js`, `src/apas.js`, `src/safe-send.js` (never-throwing `sendMessage`, #196), `src/popup.html` and `src/popup.js` (lets you grant site access, which Firefox requires).
- **Logo** (Hadi's Claude): `icons/{16,32,48,128}.png` (manifest `icons` and `action.default_icon`; the popup header uses `48.png`) and `src/logo-data.js` (a 48px `data:` URI for the bar, so there are no `web_accessible_resources`) are generated from `public/brand/logo.png` by `python3 -I extension/icons/make-icons.py` (needs Pillow). Commit the output.
- **Stored:** only the pending import (`nonce`, two tab ids, start time, how many reports of a batch were delivered, and during audit automation the step, the ids of audits that already existed and the queue of audits to send: id, the program text on the list row, link) in `storage.session`. Never the report.
- **Audit automation** (Hadi's Claude, Hadi's decision 2026-10-27; `src/automation.js`): after sign-in, the bar offers **Run my audit automatically** or **I'll pick a report**. Automatic: note the existing audits on *View Previous APAS*, open *Request New APAS*, click **Run Declared Programs**, wait on the list until every audit this run created has appeared (as many new audits as declared programs, counted from the request page's Run Declared Programs table before the click; if that table isn't found, the set of new audits unchanged across two list loads, about 30 s; heuristics.md section 8), then open and send them one at a time, degree programs first (all-audits import, Hadi's Claude, 2026-12-09). Each report carries `batch: { index, total }`; the background keeps the pending import after a confirmed delivery until the last, and a failed delivery ends it. **Stop** is always shown (reports already delivered stay on planu.mn); giving up after 4 minutes sends the audits that exist, or falls back to the manual Send if none.
  - **No unbounded navigation** (#201, Hadi's Claude): a step waits up to 10 s for the element it expects (a late-rendering page counts), then corrects its page at most twice (the first at once, the second after 4 s; the count is in the saved state), then falls back to the manual Send with "APAS didn't show the audit as expected". Stop works throughout and the bar is never blank. The normal wait still reloads the list every 15 s.
  - **Focus** (#200): when keyboard focus is in the bar, each state change moves it to the new primary button (Stop while automating, or the message itself when there are no buttons). A page load made from the bar gives focus back to the bar. Nothing is focused if the student wasn't in the bar.
- **Permissions:** `storage`, plus host access to `https://umn.uachieve.com/*` and `https://planu.mn/plan/*`. No `tabs`, `cookies`, `scripting` or `<all_urls>`.

## Hand-off guarantees (#194, #195, #196)

> Written by **Hadi's Claude**, 2026-12-09.

- **Acknowledged delivery:** the background answers APAS "Sent" only after the page acknowledges the report. Background → bridge (`tabs.sendMessage`) → page (`REPORT`) → page posts `RECEIVED` with the nonce → bridge answers the background. The page only acknowledges a report whose nonce it still holds in memory, so a reload or navigation (nonce gone) or no answer within `ACK_MS` (3 s) means `page-not-listening`, and the bar shows "The planu.mn import page was closed or changed". The nonce is not persisted (a reloaded page can't resume; persisting it would only add a place the capability lives), and the report is still never stored.
- **Replaced imports:** one pending slot. A new import tells the old planu.mn tab (`STATUS replaced`) so it leaves "Waiting for APAS". The old APAS tab stays open; sending from it says the import was closed or changed.
- **Cancel:** the waiting state has a Cancel button (`CANCEL` → background `cancel`). It clears the pending import and closes the APAS tab the extension opened for it (its bar could only offer a Send that fails, and closing stops a running automation). Reports already held on planu.mn stay; Discard still clears everything.
- **Lost `storage.session`** (browser restart, extension reload): when the planu.mn tab regains focus or visibility while waiting, the page sends `CHECK`; the background answers `isPending`, and if it isn't pending the page shows the didn't-finish state (`STATUS lost`).
- **Invalidated context:** all content-script `runtime.sendMessage` calls go through `src/safe-send.js` (never throws; sync throws and rejections become `{ ok: false, error }`). APAS bar: "planu.mn's extension was updated or reloaded. Close this tab and start the import again from planu.mn." The bridge posts `UNAVAILABLE` and the page shows its error (while waiting) or not-installed state.
- **New window messages** (both `protocol.js` and `protocol.ts`): `RECEIVED`, `CANCEL`, `CHECK` (page → bridge), `UNAVAILABLE` (bridge → page), `STATUS` values `replaced` and `lost`, and `ACK_MS`. New background kinds: `cancel`, `isPending`. No new permissions.

## AMO review notes

> Written by **Hadi's Claude**, 2026-12-10.

- No extension file may use `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write` (AMO's linter flags them even for constants). `apas.js` builds the bar with `createElement`/`createElementNS` (`h`, `svg`) and a `<style>` whose `textContent` is the CSS. `src/features/apas/extensionAmoLint.test.ts` scans `extension/src` for these (plus `eval`, `new Function`, string timers).
- The report is read with `getHTML()` on a wrapper around a clone of the page's `<html>` element (same string as before), falling back to `XMLSerializer`.
- Firefox manifest: `gecko.strict_min_version` 140.0 (desktop) and `gecko_android.strict_min_version` 142.0, the Android version that supports `data_collection_permissions`.

## Build and load

```bash
node extension/build.mjs --dev    # dev: also allows http://localhost:3000/plan/*
node extension/build.mjs --dev --port 3220   # dev on another port (added by Hadi's Claude)
node extension/build.mjs          # store builds (planu.mn only)
```

Output goes to `extension/dist/chrome` and `extension/dist/firefox` (gitignored).

- **Chrome:** `chrome://extensions` → Developer mode → Load unpacked → `extension/dist/chrome`.
- **Firefox:** `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `extension/dist/firefox/manifest.json`. Then click the toolbar icon → **Allow access**, because Firefox MV3 host access is opt-in.
- Run planu.mn (`npm run dev`), open `http://localhost:3000/plan/apas` and click **Import from APAS**.
- **The site needs the APAS import flag** (Hadi's Claude, A2 #100): `next dev` has it on by default; any other build (`next build`, Vercel) shows no APAS import (`/plan/apas` is a 404) unless built with `NEXT_PUBLIC_APAS_IMPORT=1`. See `src/features/apas/flag.ts`.

## Firefox smoke test

`extension/test/firefox-smoke.mjs` loads the dev build into a real (headless) Firefox over Marionette and checks that the bridge loads on `/plan/apas` and that the page accepts its messages. It never opens UMN sites. The steps are at the top of the file.

Result on Firefox 130 (2026-10-27, Ishaan's Claude): **PASS**. The bridge's `postMessage` reaches the page with `event.source === window` and the page's origin, so the page-side checks hold in Firefox as well as Chrome.

Dev-build note: Firefox match patterns can't contain a port (`http://localhost:3000/plan/*` never matches there), so the dev build uses `http://localhost/plan/*`. A port-less pattern matches every port in both browsers. The background still accepts `start` only from the exact `http://localhost:3000` origin.

## Comparing planu.mn with a real APAS report (Phase C/C4)

> Added by **Hadi's Claude**, 2026-11-03.

In the app: import the audit on `/plan/apas`, then open the plan (or any plan with that program) **in the same tab**. The requirements rail shows "APAS says: …" on requirements it could pair by name, and the number of disagreements under the program name. Nothing is stored, so closing or reloading the tab clears it. So does any of these: Discard, or the signed-in account changing (sign-out, sign-in or switching accounts). Token refreshes and leaving the page and coming back don't clear it A cancelled or failed import, or a page that isn't an audit, keeps the reports already held, and each report has its own Remove (L17). (list checked against `src/features/apas/importedAudit.ts`, `useApasImport.ts` and `ParsedAudit.tsx`; Hadi's Claude, 2026-12-07, from reviewer B's note on #90). Automation now sends every program's audit in one run (a minor, second major or honors too); **Add another report** with **I'll pick a report** is for one-off reports; each program in the plan is compared with its own report (B1 multi-audit, Hadi's Claude; the extension itself is unchanged). planu.mn's side uses the plan's courses that are also on the audit, so a course on the audit that the plan lacks shows as a disagreement.

From the command line, for a report saved with **Save a copy (.html)**:

```bash
npm run dev                                                   # another terminal; the script uses its API
node scripts/apas-compare.ts ~/Downloads/apas-report-2026-11-03.html 019627107   # CourseDog program id (CS B.S.)
node scripts/apas-compare.ts apas-report-2026-11-03.html 019627107 --base http://localhost:3220   # dev server on another port
```

It prints each pair (agree, disagree or unchecked), the APAS requirements with no planu.mn match and the planu.mn requirements with no APAS match. The report is read from disk and parsed locally. Only course codes and catalog ids go to the local dev server, and nothing is written. **Never commit a real report or paste its output into a PR**: summarize mismatches by requirement name instead.

## APAS injection (L21)

> Written by **Hadi's Claude**, 2026-12-07. Hadi approved it on 2026-10-27 (`docs/human/roadmap.md`, "APAS automation and injection"). The UMN policy check stays in Phase Y.

Shows what the student's plan schedules next to course lists on their own APAS audit. Opt-in, read-only, removable.

1. **Send:** on a plan in planu.mn (flag on, extension installed), **Send plan to APAS overlay**. Only course codes, term codes and term labels go to the extension (`src/features/apas/sendPlan.ts`). The bridge relays them, the background re-checks them (`sanitizePlan`) and keeps them in `storage.session` (gone when the browser closes).
2. **Switch on:** toolbar popup, **Show my planu.mn plan on APAS pages**. Off by default (`storage.local`). **Forget the plan I sent** clears it.
3. **See:** on an audit page (`#audit .requirement`) `src/inject.js` adds a "from planu.mn: Fall 2027" label after each "Select from" course in the plan (wildcards such as `CSCI 4***` list the matching planned courses), a note on incomplete sub-requirements, and a chip with **Turn off**. An audit that renders after the page loaded is picked up too: `inject.js` watches the page for at most 10 s and draws once when `#audit .requirement` appears (#201). Rules: `docs/agent/heuristics.md` section 9.

Guarantees, checked by `src/features/apas/inject.test.ts` on the synthetic fixture: every added element carries `data-planumn-injected` and a hover text saying it is not part of the audit; labels use `textContent` only; nothing APAS wrote is changed (removing the labels restores the page exactly); no forms, buttons or links are added except the chip's button; no network request (the script has none, and no new host permission was added). New files: `src/inject-core.js` (matching and drawing, no browser APIs), `src/inject.js` (wiring). Both are listed in `build.mjs`; no new permissions.

Not verified: a real browser against a real audit (needs a UMN login). The selectors come from the two real reports the parser was written from, so a markup change on APAS silently shows nothing.

## Not verified yet
- The APAS landing URL: we open the `umn.uachieve.com` root, which One Stop links to. Real report URLs and markup are still needed from a human.
- Not yet tested end to end in a real browser against APAS: that needs a UMN login, which agents don't do. Hadi or Michael need to run it once.
- The full start → APAS tab → Send flow in Firefox (the smoke test stops before opening UMN).
