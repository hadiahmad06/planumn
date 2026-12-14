import type { Locator, Page } from "@playwright/test";
import { COURSES, expect, freshTerms, openSeeded, seededPlan, semester } from "./fixtures";

const [fall, spring] = freshTerms();

/**
 * Target-size and text-size probes shared by `target-sizes.spec.ts` (desktop, 24px) and `mobile.spec.ts`
 * (touch, 44px). Written by Hadi's Claude, 2026-12-14 (UI audit #266, #268, #269, #270; policy in #271 Q2, Q3).
 *
 * The size of a control is what takes its click, not what it draws: the probe asks `elementFromPoint` around
 * the control and takes the bounding box of every point that lands on it (a pseudo-element hit area counts,
 * as in the audit's detector E).
 */
export interface Hit {
  name: string;
  drawn: string;
  hit: string;
  min: number;
}

const PROBE = `(root, skip) => {
  const sel = 'a[href],button,summary,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=menuitem]';
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = [];
  const els = [...(root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)];
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (skip && el.closest(skip)) continue;
    if (cs.display === "none" || cs.visibility !== "visible" || el.disabled || el.closest("[aria-hidden=true],[inert]")) continue;
    // Inline links inside a sentence are exempt (WCAG 2.5.8 "inline" exception).
    const parent = el.parentElement;
    if (cs.display === "inline" && el.tagName === "A" && parent && [...parent.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim())) continue;
    el.scrollIntoView({ block: "center", inline: "center" });
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue; // visually hidden (sr-only) inputs
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    const pad = 26;
    for (let y = Math.max(0, r.top - pad); y <= Math.min(vh - 1, r.bottom + pad); y += 1)
      for (let x = Math.max(0, r.left - pad); x <= Math.min(vw - 1, r.right + pad); x += 1) {
        const hit = document.elementFromPoint(x, y);
        if (hit && el.contains(hit)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
    const w = x1 < 0 ? 0 : x1 - x0 + 1, h = x1 < 0 ? 0 : y1 - y0 + 1;
    const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\\s+/g, " ").slice(0, 40);
    out.push({ name: el.tagName.toLowerCase() + " " + name, drawn: Math.round(r.width * 10) / 10 + "x" + Math.round(r.height * 10) / 10, hit: w + "x" + h, min: Math.min(w, h) });
  }
  return out;
}`;

/** Every interactive control inside `root`, with its drawn size and the size that takes the click. */
export async function hitAreas(root: Locator, skip = ""): Promise<Hit[]> {
  // The probe travels as source text and is evaluated in the page (a `new Function` wrapper loses the second argument).
  return root.evaluate((el, [src, skipSel]) => (0, eval)(src)(el, skipSel) as Hit[], [PROBE, skip] as const);
}

/** The controls under `min` px on their short side, as "name (drawn, hit)" lines (empty when all pass). */
export async function undersized(root: Locator, min: number, skip = ""): Promise<string[]> {
  return (await hitAreas(root, skip)).filter((h) => h.min < min).map((h) => `${h.name} drawn ${h.drawn}, hit ${h.hit} (< ${min})`);
}

/** Text under `min` px inside `root`: each element that has its own text node, with the computed size. */
export async function smallText(root: Locator, min = 12): Promise<string[]> {
  return root.evaluate((el, limit) => {
    const bad: string[] = [];
    for (const e of [el, ...el.querySelectorAll("*")]) {
      if (e instanceof SVGElement) continue;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
      if (!own.length) continue;
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility !== "visible") continue;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (e.closest(".sr-only,[aria-hidden=true]")) continue;
      const size = parseFloat(cs.fontSize);
      if (size < limit) bad.push(`${e.tagName.toLowerCase()} "${(e.textContent ?? "").trim().slice(0, 30)}" ${size}px`);
    }
    return bad;
  }, min);
}

export async function isCoarse(page: Page): Promise<boolean> {
  return page.evaluate(() => window.matchMedia("(pointer: coarse)").matches);
}

/** Course cards (and their info / move / add buttons) have their own owner and tests: left out of these sweeps. */
/** A course card is the `li` that holds its "Course details" button (the phone variant has no `data-course-card`). */
export const CARD_SKIP = 'li:has(button[aria-label^="Course details"])';

/** A plan with a course in two semesters and a placeholder slot, open in the editor, workload badge loaded. */
export async function openEditorWithSlot(page: Page) {
  const plan = seededPlan({ [fall]: [COURSES.csci2041.id], [spring]: [COURSES.csci1933.id] });
  plan.semesters[0].placeholders = [{ key: "slot-1", label: "Lib Ed placeholder", credits: 3 }];
  await openSeeded(page, plan);
  await expect(semester(page, fall)).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove placeholder Lib Ed placeholder" })).toBeVisible();
  // The workload badge appears once the catalog details of the semester's courses have loaded.
  await expect(semester(page, spring).locator("[data-info-tip]").filter({ hasText: /light|moderate|heavy|no rating/ })).toBeVisible();
}

export async function sweepEditor(page: Page, min: number) {
  const bad: string[] = [];
  const roots = {
    "top bar": page.locator("header.sticky.top-0"),
    "plan header": page.locator("[data-plan-header]"),
    "plan status row": page.getByRole("group", { name: "Plan status" }),
    "schedule": page.locator("main section[aria-label]"),
  };
  for (const [name, root] of Object.entries(roots)) {
    for (const el of await root.all()) bad.push(...(await undersized(el, min, CARD_SKIP)).map((m) => `${name}: ${m}`));
  }
  const add = page.getByRole("button", { name: /^Add year/ });
  if (await add.count()) bad.push(...(await undersized(add.first(), min)).map((m) => `add year: ${m}`));
  return bad;
}


/**
 * Touch overlap check (PR #273 review): for every `.hit-area` control (and the plan title and search inputs) inside the plan header, top bar, banner, search and
 * semester headers, the grown ::after hit area must not sit on top of a neighbour. A control's own centre and its visible
 * top and bottom edges (2px inside) must hit itself or a descendant, and the points 15px either side of its centre
 * (left, right, above, below) must never land in the grown tap area of a different interactive control (its own drawn box is fine). Cards are skipped, as in the sweeps.
 */
const OVERLAP_PROBE = `(roots, skip) => {
  const interactive = 'a[href],button,summary,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=menuitem],[role=tab]';
  const seen = new Set();
  const problems = [];
  const describe = (e) => e ? e.tagName.toLowerCase() + " " + ((e.getAttribute("aria-label") || e.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 32)) : "nothing";
  let checked = 0;
  for (const root of roots) {
    for (const el of root.querySelectorAll(".hit-area,input[aria-label=\\"Plan title\\"],input[role=combobox]," + interactive)) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (skip && el.closest(skip)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility !== "visible" || el.disabled || el.closest("[aria-hidden=true],[inert]")) continue;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      checked++;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const label = el.labels && el.labels[0];
      const own = (p) => { const h = document.elementFromPoint(p[0], p[1]); return !!h && (el.contains(h) || (!!label && label.contains(h))); };
      const name = describe(el);
      // A 5 x 3 grid over the visible box (2px inside its edges, corners left out): every point must hit the control or a descendant.
      const xs = [r.left + 2, r.left + r.width * 0.25, cx, r.left + r.width * 0.75, r.right - 2];
      const ys = [r.top + 2, cy, r.bottom - 2];
      // Rounded corners are not part of the box: the top and bottom rows skip the two outer columns.
      for (const y of ys) for (const x of xs) {
        if (y !== cy && (x === xs[0] || x === xs[4])) continue;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        if (!own([x, y])) problems.push(name + ": its box at " + Math.round(x - r.left) + "," + Math.round(y - r.top) + " is covered by " + describe(document.elementFromPoint(x, y)));
      }
      // 15px either side of the centre, clamped into the drawn box (a 20px-tall pill has no point 15px away that is still on it).
      const cl = (v, lo, hi) => Math.max(lo + 2, Math.min(hi - 2, v));
      for (const [label, p] of [["left", [cl(cx - 15, r.left, r.right), cy]], ["right", [cl(cx + 15, r.left, r.right), cy]], ["above", [cx, cl(cy - 15, r.top, r.bottom)]], ["below", [cx, cl(cy + 15, r.top, r.bottom)]]]) {
        const h = document.elementFromPoint(p[0], p[1]);
        const other = h && h.closest(interactive);
        // Landing inside the neighbour's own drawn box is plain adjacency; landing in the grown zone around it is the bug.
        const inBox = other && (() => { const q = other.getBoundingClientRect(); return p[0] >= q.left && p[0] <= q.right && p[1] >= q.top && p[1] <= q.bottom; })();
        if (other && !inBox && other !== el && !el.contains(other)) problems.push(name + ": the point 15px " + label + " of its centre lands on " + describe(other));
      }
    }
  }
  return { checked, problems };
}`;

export async function hitOverlaps(page: Page): Promise<{ checked: number; problems: string[] }> {
  const roots = ["header.sticky.top-0", "[data-plan-header]", '[role=group][aria-label="Plan status"]', '[data-testid="browser-plan-banner"]', '[data-testid="browser-plan-toast"]', "main", "aside"];
  return page.evaluate(
    ([src, selectors, skip]) => {
      const found = selectors.flatMap((s) => [...document.querySelectorAll(s)]);
      return (0, eval)(src)(found, skip) as { checked: number; problems: string[] };
    },
    [OVERLAP_PROBE, roots, CARD_SKIP] as const,
  );
}
