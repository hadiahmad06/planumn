import type { CDPSession, Page } from "@playwright/test";
import { card, COURSES, expect, freshTerms, openSeeded, seededPlan, semester, storedPlan, test } from "./fixtures";

/** Touch drag on tablets (#277). Hadi's Claude, 2026-12-15. A press-and-hold picks a card up; a quick swipe scrolls. */

const [fall, spring] = freshTerms();
const hasCourse = (plan: Awaited<ReturnType<typeof storedPlan>>, termIndex: number, id: number) =>
  (plan?.semesters[termIndex]?.courses as { id: number }[] | undefined)?.some((c) => c.id === id) ?? false;

type Point = { x: number; y: number };
const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", p?: Point) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: p!.x, y: p!.y }] });
/** A point on the card face itself: the ⚠/Elective tips and the ⓘ button sit over parts of it and are not drag handles. */
const grip = async (loc: ReturnType<typeof card>): Promise<Point> => {
  const b = (await loc.boundingBox())!;
  const p = { x: b.x + 14, y: b.y + b.height - 8 };
  expect(await loc.evaluate((el, q) => document.elementFromPoint(q.x, q.y) === el || el.contains(document.elementFromPoint(q.x, q.y)), p)).toBe(true);
  return p;
};
const center = async (loc: ReturnType<typeof card> | ReturnType<typeof semester>): Promise<Point> => {
  const b = (await loc.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
async function glide(cdp: CDPSession, from: Point, to: Point, steps: number) {
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, "touchMove", { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await new Promise((r) => setTimeout(r, 16));
  }
}
async function setup(page: Page) {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id], [spring]: [COURSES.csci1933.id] }));
  return page.context().newCDPSession(page);
}

for (const size of [
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
]) {
  test.describe(`touch ${size.width}x${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test("a long press picks a card up and a drag drops it into another semester", async ({ stubbed: page }) => {
      const cdp = await setup(page);
      const target = semester(page, spring);
      const from = await grip(card(page, fall, COURSES.csci2041));
      const to = await center(target);
      await touch(cdp, "touchStart", from);
      await page.waitForTimeout(450); // past the 250ms hold, still short of Radix's 700ms long-press menu
      await glide(cdp, from, to, 20);
      await expect(target).toHaveClass(/bg-accent-soft\/60/);
      await touch(cdp, "touchEnd");
      await expect(card(page, spring, COURSES.csci2041)).toBeVisible();
      await expect(card(page, fall, COURSES.csci2041)).toHaveCount(0);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect.poll(async () => hasCourse(await storedPlan(page), 1, COURSES.csci2041.id)).toBe(true);
      expect(hasCourse(await storedPlan(page), 0, COURSES.csci2041.id)).toBe(false);
    });

    test("holding still after pickup does not open the card menu", async ({ stubbed: page }) => {
      const cdp = await setup(page);
      const from = await grip(card(page, fall, COURSES.csci2041));
      await touch(cdp, "touchStart", from);
      await page.waitForTimeout(1_000);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await touch(cdp, "touchEnd");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(card(page, fall, COURSES.csci2041)).toBeVisible();
    });

    test("a quick swipe scrolls the page and does not move the card", async ({ stubbed: page }) => {
      const cdp = await setup(page);
      const main = page.locator("main"); // the editor scrolls inside <main>, not the window
      const top = () => main.evaluate((el) => el.scrollTop);
      const before = await top();
      const from = await grip(card(page, fall, COURSES.csci2041));
      await touch(cdp, "touchStart", from);
      await glide(cdp, from, { x: from.x, y: from.y - 150 }, 10); // ~160ms: a swipe, not a hold
      await touch(cdp, "touchEnd");
      await expect.poll(top).toBeGreaterThan(before);
      await expect(card(page, fall, COURSES.csci2041)).toBeVisible();
      await expect(card(page, spring, COURSES.csci2041)).toHaveCount(0);
    });
  });
}
