import type { ElementHandle, Page } from "@playwright/test";
import type { Detector, Finding } from "../types";
import { installHelpers } from "./domHelpers";

/**
 * Keyboard walk (docs/agent/ui-audit-plan.md §5, the "+" row; Hadi's Claude, 2026-12-14). Presses Tab through the page
 * (at most `CAP` stops, default 400) and checks at every stop:
 *  - no focus trap: focus keeps moving, and ends by leaving the page or wrapping to the first stop; coming back to an
 *    earlier stop (other than the first) before that is a trap;
 *  - a visible focus indicator: the focused element, or one of its three nearest ancestors (a :focus-within ring), changes
 *    outline, box-shadow, border, background, text decoration or colour between focused and unfocused;
 *  - the focused element is not hidden (zero-size, invisible, transparent, inside aria-hidden or inert);
 *  - it is on screen and not clipped by the viewport or a scroll area (Chrome scrolls it into view; this checks it did);
 *  - nothing covers it (elementFromPoint at its centre is something else): the sticky plan header (`[data-plan-header]`),
 *    or any fixed or sticky element, is reported by name.
 * Then, for the first two openers of each kind (aria-haspopup or aria-expanded: menus, popovers, dialogs): Enter opens,
 * Escape must close, and focus must return to the opener. Opening and closing changes UI state but nothing in the plan.
 *
 * Findings are `defect`, deduplicated per issue + element signature (selector without nth-of-type) with a count. It
 * clicks and types nothing except Tab, Enter and Escape. Skipped on touch cells (no keyboard there). Never call it
 * while a dialog is open (a dialog legitimately traps focus).
 */
const CAP = Number(process.env.AUDIT_KEYBOARD_CAP ?? 400);
const OPENERS_PER_KIND = 2;

interface Stop {
  index: number;
  kind: "element" | "body";
  selector: string;
  sig: string;
  name: string;
  tag: string;
  repeatOf: number | null;
  hidden: string | null;
  visibleFraction: number;
  clipped: string | null;
  coveredBy: { selector: string; sticky: boolean; planHeader: boolean } | null;
  focusVisible: boolean;
  opener: boolean;
  expanded: string | null;
  /** The previous stop's indicator verdict, measured now that it is unfocused. */
  prevIndicator: boolean | null;
}

type Issue = { issue: string; summary: string; selector: string; text: string; sig: string; data?: Record<string, number | string | boolean> };

const NO_MOTION = "*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}";

async function init(page: Page) {
  await installHelpers(page);
  // Focus styles are read right after focus moves, so a transition would hide them: switch motion off for the walk.
  await page.evaluate((css) => {
    const style = document.createElement("style");
    style.dataset.auditNoMotion = "";
    style.textContent = css;
    document.head.appendChild(style);
  }, NO_MOTION);
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    (document.activeElement as HTMLElement | null)?.blur?.();
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("*"))) if (el.scrollTop || el.scrollLeft) el.scrollTo(0, 0);
    window.scrollTo(0, 0);
    w.__kb = { seen: new Map<Element, number>(), prev: null as null | { el: Element; focusedSnap: unknown }, count: 0, opened: new Map<string, number>() };
  });
}

async function observe(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    type Snap = Record<string, string>;
    const H = (window as unknown as { __auditCD: { path(e: Element): string; name(e: Element): string; visible(e: Element): boolean } }).__auditCD;
    const kb = (window as unknown as { __kb: { seen: Map<Element, number>; prev: null | { el: Element; focusedSnap: Snap[] }; count: number } }).__kb;
    const KEYS = ["outlineStyle", "outlineWidth", "outlineColor", "boxShadow", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "borderTopWidth", "backgroundColor", "textDecorationLine", "color", "filter"] as const;
    const snap = (el: Element): Snap[] => {
      const chain: Snap[] = [];
      for (let n: Element | null = el, i = 0; n && i < 4; n = n.parentElement, i++) {
        const cs = getComputedStyle(n);
        const s: Snap = {};
        for (const k of KEYS) s[k] = cs[k];
        chain.push(s);
      }
      return chain;
    };
    const indicator = (a: Snap[], b: Snap[]) => a.some((s, i) => (i === 0 ? KEYS : (["outlineStyle", "outlineWidth", "outlineColor", "boxShadow", "borderTopColor", "borderTopWidth"] as const)).some((k) => s[k] !== b[i][k]));
    const sigOf = (el: Element) => H.path(el).replace(/:nth-of-type\(\d+\)/g, "").replace(/\d+/g, "#");

    // The previous stop, now unfocused.
    let prevIndicator: boolean | null = null;
    if (kb.prev && kb.prev.el.isConnected) prevIndicator = indicator(kb.prev.focusedSnap, snap(kb.prev.el));
    kb.prev = null;

    const el = document.activeElement;
    const base = { selector: "", sig: "", name: "", tag: "", repeatOf: null as number | null, hidden: null as string | null, visibleFraction: 1, clipped: null as string | null, coveredBy: null as Stop["coveredBy"], focusVisible: true, opener: false, expanded: null as string | null, prevIndicator };
    if (!el || el === document.body || el === document.documentElement) return { index: kb.count++, kind: "body" as const, ...base };

    const index = kb.count++;
    const repeatOf = kb.seen.has(el) ? (kb.seen.get(el) as number) : null;
    if (repeatOf === null) kb.seen.set(el, index);
    const focusedSnap = snap(el);
    kb.prev = { el, focusedSnap };

    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    let hidden: string | null = null;
    if (r.width < 2 || r.height < 2) hidden = `its box is ${Math.round(r.width)}x${Math.round(r.height)}px`;
    else if (cs.visibility === "hidden" || cs.display === "none") hidden = `it is ${cs.visibility === "hidden" ? "visibility:hidden" : "display:none"}`;
    else if (Number(cs.opacity) === 0) hidden = "it has opacity 0";
    else if (el.closest('[aria-hidden="true"]')) hidden = "it is inside aria-hidden";
    else if (el.closest("[inert]")) hidden = "it is inside an inert region";

    // Visible fraction: its box clipped by the viewport and by every scrolling or clipping ancestor.
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    let clipped: string | null = null;
    const area = Math.max(1, r.width * r.height);
    const clip = (name: string, l: number, t: number, rr: number, b: number) => {
      const before = Math.max(0, right - left) * Math.max(0, bottom - top);
      left = Math.max(left, l); top = Math.max(top, t); right = Math.min(right, rr); bottom = Math.min(bottom, b);
      const after = Math.max(0, right - left) * Math.max(0, bottom - top);
      if (after < before * 0.5 && !clipped) clipped = name;
    };
    clip("the viewport", 0, 0, window.innerWidth, window.innerHeight);
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (acs.overflowX !== "visible" || acs.overflowY !== "visible") {
        const ar = a.getBoundingClientRect();
        clip(H.path(a), ar.left, ar.top, ar.right, ar.bottom);
      }
    }
    const visibleArea = Math.max(0, right - left) * Math.max(0, bottom - top);
    const visibleFraction = visibleArea / area;
    const small = area <= window.innerWidth * window.innerHeight * 0.5;

    // Covered: what is on top at the centre of the visible part.
    let coveredBy: Stop["coveredBy"] = null;
    if (!hidden && visibleArea > 0) {
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
        let sticky = false;
        for (let a: Element | null = hit; a; a = a.parentElement) {
          const p = getComputedStyle(a).position;
          if (p === "fixed" || p === "sticky") sticky = true;
        }
        coveredBy = { selector: H.path(hit), sticky, planHeader: !!hit.closest("[data-plan-header]") };
      }
    }

    const popup = el.getAttribute("aria-haspopup");
    const expanded = el.getAttribute("aria-expanded");
    return {
      index, kind: "element" as const, selector: H.path(el), sig: sigOf(el), name: H.name(el), tag: el.localName, repeatOf, hidden,
      visibleFraction: small ? visibleFraction : visibleArea > 0 ? 1 : 0,
      clipped, coveredBy, focusVisible: el.matches(":focus-visible"),
      opener: (!!popup && popup !== "false") || expanded !== null, expanded, prevIndicator,
    };
  });
}

/** Number of visible popup-ish elements, to see whether pressing Enter opened one and Escape closed it. */
async function popupCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const H = (window as unknown as { __auditCD: { visible(e: Element): boolean } }).__auditCD;
    return Array.from(document.querySelectorAll("[role=menu],[role=dialog],[role=alertdialog],[role=listbox],[role=tooltip],[data-radix-popper-content-wrapper],[popover]")).filter((e) => H.visible(e)).length;
  });
}

async function testOpener(page: Page, opener: ElementHandle<HTMLElement>, label: string, selector: string, sig: string, issues: Issue[]) {
  const before = await popupCount(page);
  const popupAttr = await opener.getAttribute("aria-haspopup");
  const hasPopup = !!popupAttr && popupAttr !== "false";
  const wasExpanded = await opener.getAttribute("aria-expanded");
  if (wasExpanded !== "true") await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  const expanded = await opener.getAttribute("aria-expanded");
  const during = await popupCount(page);
  // A popup is a new menu, dialog or popper, or an aria-haspopup trigger that reports itself open (tips open on focus).
  // An aria-expanded button that only reveals inline content (a disclosure) is not tested for Escape: put it back.
  const isPopup = during > before || (hasPopup && (expanded === "true" || wasExpanded === "true"));
  if (!isPopup) {
    if (expanded !== wasExpanded) await page.keyboard.press("Enter");
    return false;
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const state = await opener.evaluate((el) => {
    const H = (window as unknown as { __auditCD: { visible(e: Element): boolean; path(e: Element): string } }).__auditCD;
    const active = document.activeElement;
    return { expanded: el.getAttribute("aria-expanded"), focusOnOpener: !!active && (active === el || el.contains(active)), active: active && active !== document.body ? H.path(active) : "the page body" };
  });
  const after = await popupCount(page);
  const stillOpen = after > before || state.expanded === "true";
  if (stillOpen) issues.push({ issue: "escape-open", summary: `Escape does not close what "${label}" opened`, selector, text: label, sig, data: { popupsBefore: before, popupsAfterEscape: after } });
  if (!state.focusOnOpener && !stillOpen) issues.push({ issue: "escape-focus", summary: `After Escape closes what "${label}" opened, focus does not return to it (it is on ${state.active})`, selector, text: label, sig, data: { focusedAfter: state.active } });
  if (stillOpen) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    if ((await popupCount(page)) > before) await opener.click({ timeout: 2000 }).catch(() => undefined);
  }
  await opener.focus().catch(() => undefined);
  return true;
}

export async function walkKeyboard(page: Page, cellId: string, cap = CAP): Promise<{ findings: Finding[]; stops: number; wrapped: boolean; capHit: boolean; tabbable: number }> {
  await init(page);
  const countTabbable = () =>
    page.evaluate(() => {
      const H = (window as unknown as { __auditCD: { visible(e: Element): boolean } }).__auditCD;
      return Array.from(document.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,summary,[tabindex],[contenteditable=true]")).filter((e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled && H.visible(e)).length;
    });
  let tabbable = await countTabbable();
  const issues: Issue[] = [];
  const stops: Stop[] = [];
  const openerKinds = new Map<string, number>();
  let wrapped = false;
  let trapped = false;
  let stopCount = 0;
  const norm = (s: string) => s.replace(/(fall|spring|summer)\s+\d{4}/gi, "#").replace(/\d+/g, "#");

  for (let i = 0; i < cap; i++) {
    await page.keyboard.press("Tab");
    const s = await observe(page);
    stopCount = i + 1;
    // Verdict for the previous stop (needs the next observation: it is now unfocused).
    const prev = stops[stops.length - 1];
    if (prev && s.prevIndicator === false) issues.push({ issue: "no-indicator", summary: `No visible focus indicator on ${prev.tag} "${prev.name}" (outline, shadow, border, background and colour are the same focused and unfocused)`, selector: prev.selector, text: prev.name, sig: prev.sig });
    stops.push(s);
    if (s.kind === "body") {
      wrapped = i > 0;
      break;
    }
    if (s.repeatOf !== null) {
      // Chromium leaves the page (body) after the last stop; going straight back to stop 0 is a wrap only once every tabbable element has had its turn.
      if (s.repeatOf === 0 && i >= tabbable * 0.9) wrapped = true;
      else {
        trapped = true;
        const loop = stops.slice(s.repeatOf, i).map((x) => x.name || x.tag);
        issues.push({ issue: "trap", summary: `Focus is trapped: Tab returned to stop ${s.repeatOf} after ${i - s.repeatOf} stops (${loop.slice(0, 4).map((l) => `"${l}"`).join(" > ")}) without leaving the page`, selector: s.selector, text: s.name, sig: "trap", data: { loopLength: i - s.repeatOf, stops: i } });
      }
      break;
    }
    if (s.hidden) issues.push({ issue: "hidden", summary: `Focus lands on ${s.tag} "${s.name}" but ${s.hidden}`, selector: s.selector, text: s.name, sig: s.sig });
    if (!s.hidden && s.visibleFraction < 0.5) issues.push({ issue: "offscreen", summary: `Focused ${s.tag} "${s.name}" is ${Math.round(s.visibleFraction * 100)}% visible${s.clipped ? ` (clipped by ${s.clipped})` : ""} after focus: not scrolled into view`, selector: s.selector, text: s.name, sig: s.sig, data: { visiblePercent: Math.round(s.visibleFraction * 100) } });
    if (s.coveredBy)
      issues.push({
        issue: s.coveredBy.planHeader ? "under-header" : "covered",
        summary: `Focused ${s.tag} "${s.name}" is covered by ${s.coveredBy.planHeader ? "the sticky plan header" : s.coveredBy.sticky ? "a fixed or sticky element" : "another element"} (${s.coveredBy.selector})`,
        selector: s.selector, text: s.name, sig: s.sig, data: { coveredBy: s.coveredBy.selector },
      });
    if (s.opener && !s.hidden) {
      const key = `${norm(s.name)}|${s.tag}`;
      const done = openerKinds.get(key) ?? 0;
      if (done < OPENERS_PER_KIND) {
        openerKinds.set(key, done + 1);
        const handle = await page.evaluateHandle(() => document.activeElement as HTMLElement);
        const opened = await testOpener(page, handle.asElement() as ElementHandle<HTMLElement>, s.name, s.selector, s.sig, issues).catch(() => false);
        if (!opened) openerKinds.set(key, OPENERS_PER_KIND); // not a popup opener: don't retry its twins
        await handle.dispose();
      }
    }
  }
  // The last stop's indicator is measured by a following observation; with none (cap), blur and observe once more.
  const last = stops[stops.length - 1];
  if (last && last.kind === "element" && last.repeatOf === null && !last.hidden) {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    const t = await observe(page);
    if (t.prevIndicator === false) issues.push({ issue: "no-indicator", summary: `No visible focus indicator on ${last.tag} "${last.name}" (outline, shadow, border, background and colour are the same focused and unfocused)`, selector: last.selector, text: last.name, sig: last.sig });
  }
  const capHit = stopCount >= cap && !wrapped && !trapped;
  tabbable = Math.max(tabbable, await countTabbable()); // openers and disclosures can add tabbable elements mid-walk
  await page.evaluate(() => document.querySelector("style[data-audit-no-motion]")?.remove());
  if (capHit && tabbable < cap * 0.6) issues.push({ issue: "no-end", summary: `Tab made ${cap} stops without leaving or wrapping, but the page has only about ${tabbable} tabbable elements`, selector: "body", text: "", sig: "no-end", data: { cap, tabbable } });

  const grouped = new Map<string, { issue: Issue; count: number }>();
  for (const issue of issues) {
    const key = `${issue.issue}|${issue.sig}`;
    const hit = grouped.get(key);
    if (hit) hit.count++;
    else grouped.set(key, { issue, count: 1 });
  }
  const findings: Finding[] = Array.from(grouped.values()).map(({ issue, count }) => ({
    kind: "keyboard",
    severity: "defect",
    summary: count > 1 ? `${issue.summary} (x${count} like it)` : issue.summary,
    cell: cellId,
    where: { selector: issue.selector, text: issue.text.slice(0, 80) },
    data: { issue: issue.issue, count, ...(issue.data ?? {}) },
  }));
  return { findings, stops: stopCount, wrapped, capHit, tabbable };
}

export const detector: Detector = async (page, cell) => {
  if (cell.touch) return [];
  return (await walkKeyboard(page, cell.id)).findings;
};
