import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Hadi's Claude, 2026-12-11. #231-#234: My Plans (signed out) with full storage, long titles, focus. */

const LOCAL_URL = /\/plan\/local\/[0-9a-f-]{36}$/;
const TITLE = (page: Page) => page.getByRole("textbox", { name: "Plan title" });
const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
const FULL = "Your browser's storage for planu.mn is full. Download a plan file or delete plans in the recycle bin to make room.";

async function startPlan(page: Page, title: string) {
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await TITLE(page).fill(title);
  await TITLE(page).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
}
/** Every write now throws what browsers throw when storage is full (the message names an internal key). */
const fillStorage = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { quota?: boolean };
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      if (w.quota) throw new DOMException(`Failed to execute 'setItem' on 'Storage': Setting the value of '${k}' exceeded the quota.`, "QuotaExceededError");
      return setItem.call(this, k, v);
    };
    w.quota = true;
  });
const freeStorage = (page: Page) => page.evaluate(() => void ((window as unknown as { quota?: boolean }).quota = false));
const active = (page: Page) => page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));

test("#231 #232: Duplicate, Move to bin and Rename say storage is full, in friendly words", async ({ stubbed: page }) => {
  await startPlan(page, "Alpha plan");
  await page.goto("/plans");
  await expect(page.getByRole("link", { name: "Alpha plan", exact: true })).toBeVisible();
  await fillStorage(page);
  const alpha = page.locator("li[data-plan-row]"); // the only row; stays addressable while its link is a rename field

  await alpha.getByRole("button", { name: "Duplicate" }).click();
  await expect(alpha.getByRole("alert")).toHaveText(FULL);
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(1); // not announced twice (the empty one is Next's route announcer)
  await expect(page.getByRole("link", { name: /\(copy\)/ })).toHaveCount(0);

  await alpha.getByRole("button", { name: "Move to bin" }).click();
  await expect(alpha.getByRole("alert")).toHaveText(FULL);
  await expect(page.getByRole("link", { name: "Alpha plan", exact: true })).toBeVisible();

  await alpha.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Plan title" }).fill("Typed name");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(alpha.getByRole("alert")).toHaveText(FULL);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("Typed name");
  await expect(alpha.getByRole("alert")).not.toContainText(/planumn:|setItem|this device/);

  // Storage frees up: the same field saves.
  await freeStorage(page);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("link", { name: "Typed name", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Typed name", exact: true })).toBeVisible();
});

test("#232: the editor's save status and /plan/new use the friendly text", async ({ stubbed: page }) => {
  await startPlan(page, "Alpha plan");
  await fillStorage(page);
  await TITLE(page).fill("Changed");
  await TITLE(page).press("Enter");
  const status = page.getByRole("status").filter({ hasText: "storage for planu.mn is full" });
  await expect(status).toContainText(FULL);
  await expect(status).not.toContainText(/planumn:|setItem|exceeded the quota/);
  await expect(status.getByRole("button", { name: "Retry save" })).toBeVisible();

  await page.addInitScript(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException("Setting the value of 'planumn:plan:local-x' exceeded the quota.", "QuotaExceededError");
    };
  });
  await page.goto("/plan/new");
  await expect(page.getByRole("heading", { name: "Your plan could not be started" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(FULL);
});

test("#233: a 120-character unbroken title does not scroll /plans sideways at 375", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const long = "https://example.com/" + "x".repeat(100);
  expect(long).toHaveLength(120);
  await startPlan(page, long);
  await page.goto("/plans");
  const link = page.getByRole("link", { name: long, exact: true });
  await expect(link).toBeVisible();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  const box = (await link.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  // Renaming and the recycle bin too.
  await row(page, long).getByRole("button", { name: "Rename" }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await row(page, long).getByRole("button", { name: "Move to bin" }).click();
  await page.getByRole("radio", { name: /Recycle bin \(1\)/ }).click();
  await expect(page.getByRole("heading", { name: long })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test("#234: focus after Save name, Move to bin and Recover; Escape cancels rename", async ({ stubbed: page }) => {
  await startPlan(page, "Plan A");
  await startPlan(page, "Plan B");
  await page.goto("/plans");
  // Newest first: Plan B, then Plan A.
  await expect(page.getByRole("link", { name: "Plan A", exact: true })).toBeVisible();

  // Escape cancels and returns focus to Rename.
  await row(page, "Plan B").getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Plan title" }).fill("Not saved");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveCount(0);
  await expect(row(page, "Plan B").getByRole("button", { name: "Rename" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Not saved" })).toHaveCount(0);

  // Save name focuses the renamed row's link.
  await row(page, "Plan A").getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Plan title" }).fill("Plan A2");
  await page.getByRole("textbox", { name: "Plan title" }).press("Enter");
  await expect(page.getByRole("link", { name: "Plan A2", exact: true })).toBeFocused();

  // Move to bin focuses the neighbour's link (Plan A2 is now first, Plan B second).
  await row(page, "Plan A2").getByRole("button", { name: "Move to bin" }).click();
  await expect(page.getByRole("link", { name: "Plan B", exact: true })).toBeFocused();
  // Last one: nothing left, focus goes to the section heading.
  await row(page, "Plan B").getByRole("button", { name: "Move to bin" }).click();
  await expect(page.getByRole("heading", { name: "In your browser" })).toBeFocused();

  // Recover: the next row's control stays in the list, then the heading when empty.
  await page.getByRole("radio", { name: /Recycle bin \(2\)/ }).click();
  await page.getByRole("button", { name: "Recover" }).first().click();
  await expect(page.getByRole("button", { name: "Recover" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Recover" })).toBeFocused();
  await page.getByRole("button", { name: "Recover" }).click();
  await expect(page.getByRole("heading", { name: "In your browser" })).toBeFocused();
  expect(await active(page)).not.toContain("<body");
});
