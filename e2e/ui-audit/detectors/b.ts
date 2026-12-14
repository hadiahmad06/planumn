import type { Page } from "@playwright/test";
import { auditState, installUtil, toFindings, type Raw } from "../pageUtil";
import type { Cell, Detector, Finding } from "../types";

/**
 * Detector B (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5): lost on scroll.
 *
 * 1. At the current scroll position of the page, the plan title, Autofill, Plan check, the requirements count, View and
 *    the account menu are in the viewport (at least 60% of the box, and the point at its centre hits the control, not
 *    something sticky over it) or one tap away in "More" (phones: a menu item that brings the requirement count or View
 *    back, or opens Plan check; there is none for the title or Autofill). Editor cells only.
 * 2. Each popover and menu that opens from the page (View, Plan check, Share, account, More, a card's right-click menu,
 *    the course preview) is opened and checked: at its centre and four corners, clamped into the viewport, `elementFromPoint`
 *    is inside it, and it is not cut off by the viewport or by an ancestor that clips. Opening is skipped for controls that
 *    are not reachable at this position (reported by 1).
 * Runs on the page scroller only: the rail's own scroll does not move the header.
 */
const CONTROLS: { key: string; name: string; find: string }[] = [
  { key: "title", name: "Plan title", find: `document.querySelector('input[aria-label="Plan title"]')` },
  { key: "autofill", name: "Autofill", find: `[...document.querySelectorAll("button")].find((b) => /autofill/i.test(b.getAttribute("aria-label") || b.textContent || ""))` },
  { key: "check", name: "Plan check", find: `[...document.querySelectorAll("button")].find((b) => /plan check/i.test(b.textContent || ""))` },
  { key: "count", name: "Requirements count", find: `document.querySelector('[title="Requirements met across your programs"]') || [...document.querySelectorAll("span,div,p,button")].filter((e) => e.children.length < 4 && /^\\s*\\d+\\s*\\/\\s*\\d+\\s+requirements\\s*$/i.test(e.textContent || "")).pop()` },
  { key: "view", name: "View", find: `[...document.querySelectorAll("button")].find((b) => (b.textContent || "").trim() === "View")` },
  { key: "account", name: "Account menu", find: `document.querySelector('button[aria-label*="account menu" i]')` },
];
// What More offers on phones.
const IN_MORE: Record<string, RegExp> = { check: /plan check/i, count: /requirements met/i, view: /view options/i };

interface Probe {
  key: string;
  name: string;
  found: boolean;
  ok: boolean;
  reason?: string;
  point?: { x: number; y: number };
}

async function probeControls(page: Page): Promise<Probe[]> {
  await installUtil(page);
  return page.evaluate(
    (controls) => {
      const au = (window as unknown as { __au: { describe: (e: Element) => string } }).__au;
      return controls.map((c) => {
        const el = (0, eval)(c.find) as HTMLElement | null | undefined;
        if (!el) return { key: c.key, name: c.name, found: false, ok: false, reason: "not on the page" };
        const r = el.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const ix = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const iy = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        const area = r.width * r.height;
        if (area === 0) return { key: c.key, name: c.name, found: true, ok: false, reason: "has no size" };
        if ((ix * iy) / area < 0.6) return { key: c.key, name: c.name, found: true, ok: false, reason: "outside the viewport" };
        const x = Math.max(r.left, 0) + ix / 2;
        const y = Math.max(r.top, 0) + iy / 2;
        // A disabled control takes no pointer events, so a hit test goes through it to its parent: not a cover.
        if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true" || getComputedStyle(el).pointerEvents === "none") return { key: c.key, name: c.name, found: true, ok: true };
        const hit = document.elementFromPoint(x, y);
        if (!hit || !el.contains(hit)) return { key: c.key, name: c.name, found: true, ok: false, reason: `covered by ${hit ? au.describe(hit) : "nothing"}`, point: { x, y } };
        return { key: c.key, name: c.name, found: true, ok: true, point: { x, y } };
      });
    },
    CONTROLS.map(({ key, name, find }) => ({ key, name, find })),
  );
}

/** Texts of More's menu items, or null when there is no More button reachable. */
async function moreItems(page: Page): Promise<string[] | null> {
  const more = page.locator('button[aria-label="More plan actions"]').first();
  if ((await more.count()) === 0) return null;
  const box = await more.boundingBox();
  const vp = page.viewportSize();
  if (!box || !vp || box.y + box.height / 2 < 0 || box.y + box.height / 2 > vp.height) return null;
  const hit = await page.evaluate(({ x, y }) => {
    const b = document.querySelector('button[aria-label="More plan actions"]');
    const t = document.elementFromPoint(x, y);
    return Boolean(b && t && b.contains(t));
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  if (!hit) return null;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  const items = await page.locator('[role="menuitem"]').allInnerTexts();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  return items;
}

const POPUP = `[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [data-radix-popper-content-wrapper] > *`;
/** Each opener only counts the kind of popup it should open (a hover preview can be on screen while a menu opens). */
const KIND: Record<string, string> = {
  View: '[data-radix-popper-content-wrapper] > *, [role="dialog"]',
  "Plan check": '[data-radix-popper-content-wrapper] > *, [role="dialog"]',
  Share: '[role="dialog"]',
  More: '[role="menu"]',
  "Course menu": '[role="menu"]',
  "Course preview": '[role="dialog"]',
  "Account menu": '[role="menu"]',
};

/** Analyse the newest popup that was not there before: covered corners, cut-off edges, clipping ancestors. */
async function analysePopup(page: Page, name: string, kind: string): Promise<{ opened: boolean; raw: Raw[] }> {
  return page.evaluate(
    ([name, popup]) => {
      const au = (window as unknown as { __au: { describe: (e: Element) => string; label: (e: Element) => string; box: (e: Element) => { x: number; y: number; width: number; height: number }; chain: (e: Element) => Element[]; visible: (e: Element) => boolean } }).__au;
      const seen = (window as unknown as { __auSeen: Set<Element> }).__auSeen;
      const pops = [...document.querySelectorAll(popup)].filter((e) => !seen.has(e) && au.visible(e));
      const pop = pops[pops.length - 1] as HTMLElement | undefined;
      if (!pop) return { opened: false, raw: [] as { summary: string; severity?: "defect"; where?: Record<string, unknown>; data?: Record<string, number | string | boolean> }[] };
      const raw: { summary: string; severity?: "defect"; where?: Record<string, unknown>; data?: Record<string, number | string | boolean> }[] = [];
      const r = pop.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const clampX = (x: number) => Math.min(Math.max(x, 0), vw - 1);
      const clampY = (y: number) => Math.min(Math.max(y, 0), vh - 1);
      const radius = Math.max(...["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"].map((k) => parseFloat(getComputedStyle(pop)[k as "borderTopLeftRadius"]) || 0));
      // Hit testing follows rounded corners, so a corner point must sit inside the curve.
      const inset = Math.max(3, Math.ceil(radius * 0.3) + 2);
      const pts: [string, number, number][] = [
        ["centre", r.left + r.width / 2, r.top + r.height / 2],
        ["top-left corner", r.left + inset, r.top + inset],
        ["top-right corner", r.right - inset, r.top + inset],
        ["bottom-left corner", r.left + inset, r.bottom - inset],
        ["bottom-right corner", r.right - inset, r.bottom - inset],
      ];
      const covered: string[] = [];
      const coverers = new Set<string>();
      for (const [label, x, y] of pts) {
        const cx = clampX(x);
        const cy = clampY(y);
        // A point clamped out of the popover is not testable; clamp into its box too.
        if (cx < r.left - 1 || cx > r.right + 1 || cy < r.top - 1 || cy > r.bottom + 1) continue;
        const hit = document.elementFromPoint(cx, cy);
        if (!hit || !pop.contains(hit)) {
          covered.push(label);
          coverers.add(hit ? au.describe(hit) : "nothing");
        }
      }
      const where = { selector: au.describe(pop), text: au.label(pop).slice(0, 60), box: au.box(pop) };
      if (covered.length) raw.push({ summary: `${name} popup is covered by ${[...coverers].join(", ")}`, where, data: { coveredAt: covered.join(", ") } });
      const cut: string[] = [];
      if (r.left < -1) cut.push(`left ${Math.round(-r.left)}px`);
      if (r.top < -1) cut.push(`top ${Math.round(-r.top)}px`);
      if (r.right > vw + 1) cut.push(`right ${Math.round(r.right - vw)}px`);
      if (r.bottom > vh + 1) cut.push(`bottom ${Math.round(r.bottom - vh)}px`);
      if (cut.length) raw.push({ summary: `${name} popup is cut off by the viewport`, where, data: { cutOff: cut.join(", "), viewport: `${vw}x${vh}` } });
      for (const a of au.chain(pop)) {
        if (a === document.documentElement || a === document.body) continue;
        const s = getComputedStyle(a);
        if (s.overflowX === "visible" && s.overflowY === "visible") continue;
        const ar = a.getBoundingClientRect();
        if (r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1) {
          raw.push({ summary: `${name} popup is clipped by its ancestor ${au.describe(a)}`, where, data: { ancestor: au.describe(a) } });
          break;
        }
      }
      return { opened: true, raw };
    },
    [name, kind] as const,
  );
}

async function closePopup(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(120);
  const still = await page.evaluate((popup) => {
    const seen = (window as unknown as { __auSeen: Set<Element> }).__auSeen;
    return [...document.querySelectorAll(popup)].some((e) => !seen.has(e) && (e as HTMLElement).getBoundingClientRect().width > 0);
  }, POPUP);
  if (still) {
    // Not closed by Escape (the course preview, a modal that lost focus): its own close button.
    const close = page.getByRole("button", { name: /^close/i }).first();
    if (await close.count()) await close.click({ timeout: 1500 }).catch(() => undefined);
    await page.waitForTimeout(150);
  }
}

async function openAndInspect(page: Page, label: string, act: () => Promise<boolean>): Promise<Raw[]> {
  const name = label;
  await page.evaluate((popup) => {
    const w = window as unknown as { __auSeen?: Set<Element> };
    w.__auSeen = new Set([...document.querySelectorAll(popup)].filter((e) => (e as HTMLElement).getBoundingClientRect().width > 0));
  }, POPUP);
  try {
    if (!(await act())) return [];
  } catch {
    return [];
  }
  await page.waitForTimeout(name === "Course preview" ? 600 : 300);
  const res = await analysePopup(page, name, KIND[name] ?? POPUP);
  await closePopup(page);
  return res.raw;
}

async function clickCentre(page: Page, selector: string, button: "left" | "right" = "left"): Promise<boolean> {
  const point = await page.evaluate((sel) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const x = Math.min(Math.max(r.left + r.width / 2, 1), vw - 2);
      const y = Math.min(Math.max(r.top + r.height / 2, 1), vh - 2);
      if (r.width < 4 || r.height < 4 || r.right < 0 || r.left > vw || r.bottom < 0 || r.top > vh) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && el.contains(hit)) return { x, y };
    }
    return null;
  }, selector);
  if (!point) return false;
  await page.mouse.click(point.x, point.y, { button });
  return true;
}

export const detect: Detector = async (page: Page, cell: Cell): Promise<Finding[]> => {
  const raw: Raw[] = [];
  const state = await auditState(page);
  // The popovers of every page that has the top bar, the controls only in the editor.
  const editor = cell.page === "editor";
  if (state.scroller === "rail") return [];
  const probes = editor ? await probeControls(page) : [];
  // More exists in a narrow (< 768px) or short (< 560px) window, measured on the real viewport (a 200 % zoom cell is half its nominal width).
  const vp = page.viewportSize();
  const compact = !vp || vp.width < 768 || vp.height < 560;
  let more: string[] | null | undefined;
  for (const p of probes) {
    if (p.ok) continue;
    if (!p.found) {
      if (p.key !== "count") raw.push({ summary: `${p.name} is not on the page`, where: { text: p.name } });
      continue;
    }
    const inMore = IN_MORE[p.key];
    if (inMore && compact) {
      more ??= await moreItems(page);
      if (more?.some((t) => inMore.test(t))) continue;
    }
    raw.push({ summary: `${p.name} is ${p.reason?.startsWith("covered") ? p.reason : "not in the viewport"} and not one tap away in More`, where: { text: p.name }, data: { reason: p.reason ?? "" } });
  }
  await installUtil(page);
  const point = (key: string) => probes.find((p) => p.key === key && p.ok)?.point;
  const run = async (name: string, act: () => Promise<boolean>) => raw.push(...(await openAndInspect(page, name, act)));
  const clickAt = (pt?: { x: number; y: number }) => async () => {
    if (!pt) return false;
    await page.mouse.click(pt.x, pt.y);
    return true;
  };
  if (editor) {
    await run("View", clickAt(point("view")));
    await run("Plan check", clickAt(point("check")));
    await run("Share", () => clickCentre(page, 'button[aria-label="Share snapshot"]'));
    if (compact) await run("More", () => clickCentre(page, 'button[aria-label="More plan actions"]'));
    await run("Course menu", () => clickCentre(page, "[data-course-card]", "right"));
    await run("Course preview", async () => (await clickCentre(page, 'button[aria-label^="Course details for"]')) || clickCentre(page, "[data-course-card]"));
  }
  await run("Account menu", () => clickCentre(page, 'button[aria-label*="account menu" i]'));
  return toFindings("B", cell, raw);
};
export default detect;
