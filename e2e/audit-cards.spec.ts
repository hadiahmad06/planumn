import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { heavy1, openHeavy } from "./ui-audit/fixtures";

/**
 * UI audit follow-ups: course card name and heading outline (axe, as the audit's detector runs it), the header's
 * reachability on short windows, and popovers on short viewports (#265, #266). Hadi's Claude, 2026-12-14.
 * 200 % zoom is emulated by halving the viewport (1280x800 at 200 % is 640x400 CSS px).
 */
const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve("axe-core/axe.min.js");

async function axeViolations(page: Page, rules: string[]) {
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async (ids) => {
    const axe = (window as unknown as { axe: { run(ctx: Document, o: object): Promise<{ violations: { id: string; nodes: { html: string; failureSummary?: string }[] }[] }> } }).axe;
    // The whole default rule set runs (like the audit's detector); only the two rules under test are reported.
    const r = await axe.run(document, { resultTypes: ["violations"] });
    return r.violations.filter((v) => ids.includes(v.id)).map((v) => ({ id: v.id, count: v.nodes.length, first: v.nodes[0]?.html.slice(0, 160), why: v.nodes[0]?.failureSummary?.replace(/\s+/g, " ").slice(0, 300) }));
  }, rules);
}

test("heavy plan: no axe label-content-name-mismatch or heading-order violation", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHeavy(page, await heavy1());
  await expect(page.locator("[data-course-card]").first()).toBeVisible();
  expect(await axeViolations(page, ["label-content-name-mismatch", "heading-order"])).toEqual([]);
  // The outline is h1, then an h2 for the schedule, then the term headings.
  const levels = await page.locator("main").evaluate((m) => [...m.querySelectorAll("h1,h2,h3")].map((h) => Number(h.tagName[1])));
  const schedule = levels.indexOf(2);
  expect(schedule).toBeGreaterThan(0);
  expect(levels[0]).toBe(1);
  expect(levels.slice(schedule + 1).every((l) => l === 3)).toBe(true);
  await expect(page.getByRole("main").getByRole("heading", { level: 2, name: "Schedule" })).toHaveCount(1);
});

test("heavy plan, phone width: no axe label-content-name-mismatch or heading-order violation", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openHeavy(page, await heavy1());
  await expect(page.locator("main li button[aria-label]").first()).toBeVisible();
  expect(await axeViolations(page, ["label-content-name-mismatch", "heading-order"])).toEqual([]);
});

/** Plan check, the requirements count and View, each either in view (and not under the header) or in the More menu. */
async function reachable(page: Page) {
  const main = page.locator("main");
  await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect.poll(() => main.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)).toBe(true);
  await page.waitForTimeout(300);
  const inView = (name: RegExp) =>
    page.getByRole("group", { name: "Plan status" }).getByRole("button", { name }).first().evaluate((el) => {
      const b = el.getBoundingClientRect();
      if (b.height === 0 || b.top < 0 || b.bottom > innerHeight) return false;
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return Boolean(hit && el.contains(hit));
    }).catch(() => false);
  const more = page.getByRole("button", { name: "More plan actions" });
  let items: string[] = [];
  if (await more.isVisible()) {
    await more.click();
    items = await page.getByRole("menuitem").allTextContents();
    await page.keyboard.press("Escape");
  }
  const inMore = (re: RegExp) => items.some((t) => re.test(t));
  return {
    planCheck: (await inView(/^Plan check|check/i)) || inMore(/Plan check/),
    view: (await inView(/^View$/)) || inMore(/View options/),
    requirements: (await inView(/\d+\s*\/\s*\d+|requirements/i)) || inMore(/requirements met/),
    headerShare: await page.locator("[data-plan-header]").evaluate((h) => h.getBoundingClientRect().height / (h.closest("main")!.clientHeight)),
  };
}

for (const [w, h, what] of [
  [640, 400, "1280x800 at 200 %"],
  [512, 384, "1024x768 at 200 %"],
  [384, 400, "768x800 at 200 %"],
  [768, 300, "short tablet"],
  [960, 540, "1920x1080 at 200 %"],
] as const) {
  test(`header: Plan check, View and the requirements count stay reachable after scrolling at ${w}x${h} (${what})`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openHeavy(page, await heavy1());
    const r = await reachable(page);
    expect(r.planCheck, "Plan check").toBe(true);
    expect(r.view, "View").toBe(true);
    expect(r.requirements, "requirements count").toBe(true);
    // The pinned header leaves most of the scroll area to the schedule.
    expect(r.headerShare).toBeLessThan(0.5);
  });
}

for (const [w, h] of [[640, 400], [384, 400], [768, 300]] as const) {
  for (const name of ["View", "Plan check"] as const) {
    test(`popover: ${name} fits inside ${w}x${h} and scrolls inside`, async ({ stubbed: page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openHeavy(page, await heavy1());
      const group = page.getByRole("group", { name: "Plan status" });
      // Playwright scrolls the trigger into reach (in a compact header the status row scrolls with the page).
      await group.getByRole("button", { name: name === "Plan check" ? /check/i : name }).first().click();
      const pop = page.locator("[data-radix-popper-content-wrapper] > *").first();
      await expect(pop).toBeVisible();
      const m = await pop.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, vw: innerWidth, vh: innerHeight, overflowY: getComputedStyle(el).overflowY, scrolls: el.scrollHeight > el.clientHeight };
      });
      expect(m.top).toBeGreaterThanOrEqual(0);
      expect(m.bottom).toBeLessThanOrEqual(m.vh);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.right).toBeLessThanOrEqual(m.vw);
      expect(["auto", "scroll"]).toContain(m.overflowY);
    });
  }
}

/** Every item of the More menu is inside the viewport, or the menu scrolls so it can be reached (review of #274). */
async function expectMoreMenuReachable(page: Page) {
  await page.getByRole("button", { name: "More plan actions" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const m = await menu.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom, vh: innerHeight, scrolls: el.scrollHeight > el.clientHeight, overflowY: getComputedStyle(el).overflowY };
  });
  expect(m.top, "menu top").toBeGreaterThanOrEqual(0);
  expect(m.bottom, "menu bottom").toBeLessThanOrEqual(m.vh);
  const items = menu.getByRole("menuitem");
  const n = await items.count();
  expect(n).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    await item.scrollIntoViewIfNeeded();
    const box = await item.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const mr = el.closest("[role=menu]")!.getBoundingClientRect();
      return { inViewport: r.top >= 0 && r.bottom <= innerHeight, inMenu: r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1 };
    });
    expect(box.inViewport && box.inMenu, `item ${i} "${await item.innerText()}" reachable`).toBe(true);
  }
  await page.keyboard.press("Escape");
}

for (const [w, h] of [[768, 300], [640, 360]] as const) {
  for (const stuck of [false, true]) {
    test(`More menu: every item reachable at ${w}x${h}, ${stuck ? "header stuck (scrolled)" : "unscrolled"}`, async ({ stubbed: page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openHeavy(page, await heavy1());
      if (stuck) {
        await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await expect(page.locator("[data-plan-header]")).toHaveAttribute("data-stuck", "true");
      }
      await expectMoreMenuReachable(page);
    });
  }
}

test("compact header, stuck: Share is in the More menu and opens its dialog", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 640, height: 400 });
  await openHeavy(page, await heavy1());
  await expect(page.getByRole("button", { name: "Share snapshot" })).toBeVisible();
  await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(page.locator("[data-plan-header]")).toHaveAttribute("data-stuck", "true");
  await expect(page.getByRole("button", { name: "Share snapshot" })).toHaveCount(0);
  await page.getByRole("button", { name: "More plan actions" }).click();
  await page.getByRole("menuitem", { name: "Share snapshot" }).click();
  await expect(page.getByRole("dialog", { name: "Share a plan snapshot" })).toBeVisible();
});
