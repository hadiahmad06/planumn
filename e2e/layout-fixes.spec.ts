import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { heavy1, openHeavy, type HeavyFixture } from "./ui-audit/fixtures";

/**
 * Layout defects the UI audit confirmed on the heavy plans (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md
 * §2 kinds A and B). The heavy fixtures live in `e2e/ui-audit/`, but these specs run in the ordinary `desktop`
 * project, so CI guards them.
 */

async function open(page: Page, layout: "years" | "seasons", size: { width: number; height: number }): Promise<HeavyFixture> {
  const fx = await heavy1();
  (fx.display as Record<string, unknown>).layout = layout;
  await page.setViewportSize(size);
  await openHeavy(page, fx);
  await expect(page.getByRole("button", { name: /^Collapse |options$/ }).first()).toBeVisible();
  return fx;
}

/** Elements inside `root` that are positioned absolutely and whose containing block lies OUTSIDE the nearest scroll container. */
const escapees = (page: Page) =>
  page.evaluate(() => {
    const scrolls = (el: Element) => {
      const s = getComputedStyle(el);
      return [s.overflowX, s.overflowY].some((v) => v === "auto" || v === "scroll" || v === "hidden");
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll("main *, aside *")) {
      if (getComputedStyle(el).position !== "absolute") continue;
      let scroller: Element | null = el.parentElement;
      while (scroller && !scrolls(scroller)) scroller = scroller.parentElement;
      const block = (el as HTMLElement).offsetParent;
      if (scroller && block && block !== scroller && !scroller.contains(block)) out.push(`${el.tagName.toLowerCase()}.${el.className} (${(el.textContent ?? "").slice(0, 40)})`);
    }
    return out;
  });

test("seasons layout, heavy plan: nothing escapes the horizontal scroller and <main> does not scroll sideways (1280)", async ({ stubbed: page }) => {
  await open(page, "seasons", { width: 1280, height: 800 });
  const main = page.locator("main");
  const m = await main.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);
  expect(await escapees(page)).toEqual([]);
  // The scroller itself does scroll (the grid is wider than the screen): the fix keeps the overflow in it, not hides it.
  const sc = await page.locator("main div.overflow-x-auto").first().evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(sc).toBeGreaterThan(0);
});

test("years layout and the rail, heavy plan: no absolutely positioned descendant escapes its scroll container (1280)", async ({ stubbed: page }) => {
  await open(page, "years", { width: 1280, height: 800 });
  expect(await escapees(page)).toEqual([]);
  const m = await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(m).toBeLessThanOrEqual(0);
});

/** Tab through `steps` stops from `start`; return the stops whose box is not fully inside the scroller / clear of the sticky header. */
async function tabWalk(page: Page, steps: number) {
  const bad: string[] = [];
  let maxScrollLeft = 0;
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press("Tab");
    maxScrollLeft = Math.max(maxScrollLeft, await page.evaluate(() => document.querySelector("main div.overflow-x-auto")?.scrollLeft ?? 0));
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const main = document.querySelector("main");
      const header = document.querySelector("[data-plan-header]");
      if (!el || !main || !main.contains(el)) return null;
      const b = el.getBoundingClientRect();
      const m = main.getBoundingClientRect();
      const top = header ? header.getBoundingClientRect().bottom : m.top;
      const scroller = el.closest("div.overflow-x-auto")?.getBoundingClientRect();
      const left = Math.max(m.left, scroller?.left ?? -Infinity);
      const right = Math.min(m.right, scroller?.right ?? Infinity);
      const name = el.getAttribute("aria-label") || (el.textContent ?? "").trim().slice(0, 30) || el.tagName;
      const ok = b.left >= left - 1 && b.right <= right + 1 && b.top >= top - 1 && b.bottom <= m.bottom + 1;
      return { name, ok, box: [b.left, b.top, b.right, b.bottom].map(Math.round), visible: [left, top, right, m.bottom].map(Math.round) };
    });
    if (r && !r.ok) bad.push(`${r.name} box ${r.box} outside ${r.visible}`);
  }
  return { bad, maxScrollLeft };
}

test("seasons layout: tabbing through the schedule keeps each focused control fully visible in the scroller (1280)", async ({ stubbed: page }) => {
  await open(page, "seasons", { width: 1280, height: 800 });
  // Start just before the first control in the grid: the first year's options button.
  const first = page.locator("main div.overflow-x-auto").getByRole("button", { name: /options$/ }).first();
  await first.focus();
  const { bad, maxScrollLeft } = await tabWalk(page, 120);
  expect(bad).toEqual([]);
  // The walk reached the last year column, and the scroller moved sideways to show it.
  expect(maxScrollLeft).toBeGreaterThan(0);
});

test("years layout: tabbing through the schedule never leaves a focused control under the sticky header (1280)", async ({ stubbed: page }) => {
  await open(page, "years", { width: 1280, height: 800 });
  await page.getByRole("button", { name: /^Collapse / }).first().focus();
  expect((await tabWalk(page, 80)).bad).toEqual([]);
});

for (const [name, button] of [["View", "View"], ["Plan check", /^Plan check/]] as const) {
  test(`${name} popup fits a 320x406 viewport (200% zoom of a phone)`, async ({ stubbed: page }) => {
    const fx = await heavy1();
    await page.setViewportSize({ width: 320, height: 406 });
    await openHeavy(page, fx);
    const trigger = page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: button });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const popup = page.getByRole("dialog");
    await expect(popup).toBeVisible();
    const r = await popup.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, vw: window.innerWidth, vh: window.innerHeight, sh: el.scrollHeight, ch: el.clientHeight };
    });
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.right).toBeLessThanOrEqual(r.vw);
    expect(r.top).toBeGreaterThanOrEqual(0);
    expect(r.bottom).toBeLessThanOrEqual(r.vh);
    // Its own content stays reachable: if it was shortened to fit, it scrolls inside.
    if (r.sh > r.ch) expect(await popup.evaluate((el) => getComputedStyle(el).overflowY)).toMatch(/auto|scroll/);
  });
}
