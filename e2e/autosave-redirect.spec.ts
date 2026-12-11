import path from "node:path";
import type { Page } from "@playwright/test";
import { AUTOSAVE_KEY, PLANS_INDEX_KEY } from "../src/features/plans/localRepository";
import { expect, openSeeded, seededPlan, storedPlan, test } from "./fixtures";

/**
 * Signed-out plans live in the browser, one per /plan/local/<uuid> URL. Starting, importing and copying
 * always make a new plan; nothing is overwritten and nothing is asked (Hadi's Claude, 2026-12-11).
 */

const PDF = path.resolve("src/features/transcript/fixtures/synthetic-two-column.pdf");
const LOCAL_URL = /\/plan\/local\/[0-9a-f-]{36}$/;
const SEARCH = (page: Page) => page.getByRole("combobox", { name: "Search courses" });
const index = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]") as { id: string; title: string }[], PLANS_INDEX_KEY);
const courseCount = (plan: NonNullable<Awaited<ReturnType<typeof storedPlan>>>) =>
  plan.semesters.reduce((n, s) => n + s.courses.length, 0);

test("starting two plans signed out makes two plans at distinct URLs; each survives a reload with no prompt", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(SEARCH(page)).toBeVisible();
  const first = page.url();
  await page.getByRole("textbox", { name: "Plan title" }).fill("First plan");
  await page.getByRole("textbox", { name: "Plan title" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();

  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(SEARCH(page)).toBeVisible();
  const second = page.url();
  expect(second).not.toBe(first);
  await expect(page.getByRole("heading", { name: "Keep your current autosave?" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Plan title" })).not.toHaveValue("First plan");
  await expect.poll(async () => (await index(page)).length).toBe(2);

  await page.reload();
  await expect(page).toHaveURL(second);
  await expect(SEARCH(page)).toBeVisible();
  await page.goto(first);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("First plan");
});

test("a plan at an unknown /plan/local/ URL says so", async ({ stubbed: page }) => {
  await page.goto("/plan/local/00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("This plan was not found in your browser.");
});

test("an old autosave becomes the first browser plan, keeping its title, and the old key goes", async ({ stubbed: page }) => {
  const old = seededPlan({}, "Autosave from before");
  await page.addInitScript(
    ([key, value]) => {
      if (!sessionStorage.getItem("e2e:legacy")) {
        localStorage.setItem(key, value);
        sessionStorage.setItem("e2e:legacy", "1");
      }
    },
    [AUTOSAVE_KEY, JSON.stringify(old)] as const,
  );
  await page.goto("/plan/autosave");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("Autosave from before");
  expect(await page.evaluate((key) => localStorage.getItem(key), AUTOSAVE_KEY)).toBeNull();
  expect((await index(page)).map((e) => e.title)).toEqual(["Autosave from before"]);
  // Starting a new plan keeps it.
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect.poll(async () => (await index(page)).length).toBe(2);
  expect((await index(page)).map((e) => e.title)).toContain("Autosave from before");
});

test("/plan/autosave opens the most recently edited plan, or /plan/new when there are none", async ({ stubbed: page }) => {
  await page.goto("/plan/autosave");
  await expect(page).toHaveURL(LOCAL_URL); // /plan/new, which starts a plan
  await page.getByRole("textbox", { name: "Plan title" }).fill("Older");
  await page.getByRole("textbox", { name: "Plan title" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  await page.waitForTimeout(20);
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await page.getByRole("textbox", { name: "Plan title" }).fill("Newer");
  await page.getByRole("textbox", { name: "Plan title" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  const newer = page.url();
  await page.goto("/plan/autosave");
  await expect(page).toHaveURL(newer);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("Newer");
});

test("Open imported plan adds a new plan and keeps the existing one; a reload keeps the import", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}, "Existing plan"));
  await page.goto("/plan/import");
  const input = page.getByLabel("Unofficial transcript PDF");
  const submit = page.getByRole("button", { name: "Find my courses" });
  await expect(async () => {
    await input.setInputFiles(PDF);
    await expect(submit).toBeEnabled({ timeout: 500 });
  }).toPass();
  await submit.click();
  await expect(page.getByRole("heading", { name: /course entries matched/ })).toBeVisible();
  // No replace checkbox, no "keep" link: importing never overwrites.
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Keep existing autosave" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open imported plan" }).click();
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(SEARCH(page)).toBeVisible();
  await expect(page.locator("main h1:visible")).toBeFocused();
  await expect.poll(async () => courseCount((await storedPlan(page))!)).toBeGreaterThan(0);
  const before = courseCount((await storedPlan(page))!);
  expect((await index(page)).length).toBe(2);
  await page.reload();
  await expect(SEARCH(page)).toBeVisible();
  expect(courseCount((await storedPlan(page))!)).toBe(before);
});

test("After starting a plan, going back and starting another works", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}, "Old plan"));
  await page.goto("/plans");
  await page.locator('a[href="/plan/new"]:visible').first().click();
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(SEARCH(page)).toBeVisible();
  const first = page.url();
  await page.goBack();
  await expect(page).toHaveURL(/\/plans$/);
  await page.locator('a[href="/plan/new"]:visible').first().click();
  await expect(page).toHaveURL(LOCAL_URL);
  expect(page.url()).not.toBe(first);
  await expect(page.getByText("Starting your plan…").filter({ visible: true })).toHaveCount(0);
  await expect(SEARCH(page)).toBeVisible();
});

/** Two tabs on one new plan; the second tab has already renamed it to "Edited in tab two". */
async function twoTabs(page: Page, dirty: boolean) {
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(SEARCH(page)).toBeVisible();
  const title = page.getByRole("textbox", { name: "Plan title" });
  if (dirty) {
    // Writes fail in this tab, so its edit stays unsaved.
    await page.evaluate(() => {
      const w = window as unknown as { failWrites: boolean };
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (w.failWrites) throw new Error("Quota exceeded");
        return setItem.call(this, k, v);
      };
      w.failWrites = true;
    });
    await title.fill("Edited in tab one");
    await title.press("Enter");
    await expect(page.getByText("Your browser's storage for planu.mn is full", { exact: false })).toBeVisible();
  }
  const other = await page.context().newPage();
  await other.goto(page.url());
  const otherTitle = other.getByRole("textbox", { name: "Plan title" });
  await expect(otherTitle).toBeVisible();
  await otherTitle.fill("Edited in tab two");
  await otherTitle.press("Enter");
  await expect(other.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  return Object.assign(title, { other });
}

test("a plan changed in another tab with nothing unsaved here updates by itself", async ({ stubbed: page }) => {
  const title = await twoTabs(page, false);
  await expect(page.getByText("Updated from another tab")).toBeVisible();
  await expect(title).toHaveValue("Edited in tab two");
  await expect(page.getByRole("button", { name: "Keep this version" })).toHaveCount(0);
});

test("with unsaved edits, another tab's change pauses saving; Reload takes the other tab's version", async ({ stubbed: page }) => {
  const title = await twoTabs(page, true);
  await expect(page.getByText("Not saved: changed in another tab")).toBeVisible();
  await expect(page.getByText(/^Saved/)).toHaveCount(0);
  await page.evaluate(() => ((window as unknown as { failWrites: boolean }).failWrites = false));
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(title).toHaveValue("Edited in tab two");
  await expect(page.getByText("Updated from another tab")).toBeVisible();
  await expect(page.locator("main h1:visible")).toBeFocused();
  expect((await storedPlan(page))?.title).toBe("Edited in tab two");
});

test("with unsaved edits, Keep this version writes this tab's plan over the other and resumes saving", async ({ stubbed: page }) => {
  const title = await twoTabs(page, true);
  await expect(page.getByText("Not saved: changed in another tab")).toBeVisible();
  await page.evaluate(() => ((window as unknown as { failWrites: boolean }).failWrites = false));
  await page.getByRole("button", { name: "Keep this version" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  await expect(page.locator("main h1:visible")).toBeFocused();
  await expect(title).toHaveValue("Edited in tab one");
  expect((await storedPlan(page))?.title).toBe("Edited in tab one");
  await title.fill("Edited again");
  await title.press("Enter");
  await expect.poll(async () => (await storedPlan(page))?.title).toBe("Edited again");
});

test("with unsaved edits, a plan moved to the recycle bin in another tab says so and never says Saved", async ({ stubbed: page }) => {
  const title = await twoTabs(page, true);
  await expect(page.getByText("Not saved: changed in another tab")).toBeVisible();
  await page.evaluate(() => ((window as unknown as { failWrites: boolean }).failWrites = false));
  const other = (title as unknown as { other: Page }).other;
  await other.evaluate(() => {
    const key = `planumn:plan:local-${window.location.pathname.split("/").pop()}`;
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.deletion_scheduled_at = new Date(Date.now() + 30 * 86400000).toISOString();
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(page.getByText(/recycle bin or removed in another tab/)).toBeVisible();
  await expect(page.getByText(/^Saved|^Updated/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "My Plans" }).first()).toBeVisible();
  // The long status must wrap on a phone, not run off the right edge (#228 review).
  await page.setViewportSize({ width: 375, height: 800 });
  const status = page.getByRole("status").filter({ hasText: /recycle bin or removed/ });
  await expect.poll(async () => (await status.boundingBox())!.x + (await status.boundingBox())!.width).toBeLessThanOrEqual(375);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Keep this version" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  expect((await storedPlan(page))?.title).toBe("Edited in tab one");
});

test("with nothing unsaved, a plan moved to the recycle bin in another tab is flagged, not marked Updated", async ({ stubbed: page }) => {
  const title = await twoTabs(page, false);
  await expect(page.getByText("Updated from another tab")).toBeVisible();
  const other = (title as unknown as { other: Page }).other;
  await other.evaluate(() => {
    const key = `planumn:plan:local-${window.location.pathname.split("/").pop()}`;
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.deletion_scheduled_at = new Date(Date.now() + 30 * 86400000).toISOString();
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(page.getByText(/recycle bin or removed in another tab/)).toBeVisible();
  await expect(page.getByText(/^Saved|^Updated/)).toHaveCount(0);
});
