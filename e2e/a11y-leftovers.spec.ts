import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Hadi's Claude, 2026-12-11. Leftovers from the browser-saved plans review: focus ring, long save status. */

const LOCAL_URL = /\/plan\/local\/[0-9a-f-]{36}$/;
const TITLE = (page: Page) => page.getByRole("textbox", { name: "Plan title" });
const FULL = "Your browser's storage for planu.mn is full. Download a plan file or delete plans in the recycle bin to make room.";

async function startPlan(page: Page, title: string) {
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await TITLE(page).fill(title);
  await TITLE(page).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
}
const fillStorage = (page: Page) =>
  page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    let full = true;
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      if (full) throw new DOMException(`Setting the value of '${k}' exceeded the quota.`, "QuotaExceededError");
      return setItem.call(this, k, v);
    };
    (window as unknown as { free: () => void }).free = () => void (full = false);
  });
const ring = (loc: ReturnType<Page["locator"]>) =>
  loc.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), shadow: s.boxShadow };
  });

test("a heading that receives programmatic focus shows a focus ring, even after a mouse click", async ({ stubbed: page }) => {
  await startPlan(page, "Only plan");
  await page.goto("/plans");
  const row = page.locator("li[data-plan-row]");
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Move to bin" }).click(); // a mouse click, then code moves focus
  const heading = page.getByRole("heading", { name: "In your browser" });
  await expect(heading).toBeFocused();
  const r = await ring(heading);
  expect(r.style).toBe("solid");
  expect(r.width).toBeGreaterThanOrEqual(2);

  // The plan heading too (the toast's × returns focus there).
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  const toast = page.getByTestId("browser-plan-toast");
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Close" }).click();
  const h1 = page.getByRole("main").getByRole("heading", { level: 1 });
  await expect(h1).toBeFocused();
  expect((await ring(h1)).width).toBeGreaterThanOrEqual(2);
});

test("a regular control clicked with the mouse gets no ring, and the only live announcement is the alert", async ({ stubbed: page }) => {
  await startPlan(page, "Plain");
  await page.goto("/plans");
  const row = page.locator("li[data-plan-row]");
  await expect(row).toHaveCount(1);
  await fillStorage(page);
  await row.getByRole("button", { name: "Duplicate" }).click();
  const dup = row.getByRole("button", { name: "Duplicate" });
  await expect(dup).toBeFocused();
  expect((await ring(dup)).style).not.toBe("solid");
  // The error is announced once: one visible alert, and the backup live region is silent.
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(1);
  await expect(page.getByTestId("backup-announcer")).toHaveText("");
});

test("375: a long save status stays in the header, Retry save stays visible and reachable", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await startPlan(page, "Alpha plan");
  const toolbar = page.getByRole("group", { name: "Plan actions" });
  const before = await toolbar.boundingBox();
  await fillStorage(page);
  await TITLE(page).fill("Changed");
  await TITLE(page).press("Enter");
  const status = page.getByRole("status").filter({ hasText: "storage for planu.mn is full" });
  await expect(status).toContainText(FULL); // full text stays in the DOM and the accessibility tree
  const retry = status.getByRole("button", { name: "Retry save" });
  await expect(retry).toBeVisible();
  const box = await status.boundingBox();
  const after = await toolbar.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(3 * 20 + 8); // at most three lines
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  expect(after!.y - before!.y).toBeLessThanOrEqual(60);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const rb = (await retry.boundingBox())!;
  expect(rb.x).toBeGreaterThanOrEqual(0);
  expect(rb.x + rb.width).toBeLessThanOrEqual(375);

  await page.evaluate(() => (window as unknown as { free: () => void }).free());
  await retry.click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
});
