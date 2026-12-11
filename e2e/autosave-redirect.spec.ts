import path from "node:path";
import type { Page } from "@playwright/test";
import { AUTOSAVE_KEY } from "../src/features/plans/localRepository";
import { expect, openSeeded, seededPlan, test } from "./fixtures";

/**
 * A new or imported plan, once chosen, is saved to the browser autosave and the URL becomes
 * /plan/autosave, so a reload resumes it instead of asking again (Hadi's Claude, 2026-12-11).
 */

const PDF = path.resolve("src/features/transcript/fixtures/synthetic-two-column.pdf");
const PROMPT = (page: Page) => page.getByRole("heading", { name: "Keep your current autosave?" });
const stored = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { title: string; semesters: { courses: unknown[] }[] }) : null;
  }, AUTOSAVE_KEY);
const courseCount = (plan: NonNullable<Awaited<ReturnType<typeof stored>>>) =>
  plan.semesters.reduce((n, s) => n + s.courses.length, 0);

test("Replace autosave moves to /plan/autosave; reload resumes the empty plan and the old one is gone", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}, "Old plan to replace"));
  await page.goto("/plan/new");
  await expect(PROMPT(page)).toBeVisible();
  await page.getByRole("button", { name: "Replace autosave and start a plan" }).click();
  await expect(page).toHaveURL(/\/plan\/autosave$/);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  // Saved before any edit.
  await expect.poll(async () => (await stored(page))?.title).not.toBe("Old plan to replace");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await expect(PROMPT(page)).toHaveCount(0);
  expect(await stored(page)).not.toBeNull();
  expect((await stored(page))?.title).not.toBe("Old plan to replace");
});

test("with no autosave, /plan/new moves to /plan/autosave and a reload keeps the plan", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await expect(page).toHaveURL(/\/plan\/autosave$/);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await expect(PROMPT(page)).toHaveCount(0);
});

test("Open imported plan moves to /plan/autosave and a reload keeps the imported plan", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}, "Old plan to replace"));
  await page.goto("/plan/import");
  const input = page.getByLabel("Unofficial transcript PDF");
  const submit = page.getByRole("button", { name: "Find my courses" });
  await expect(async () => {
    await input.setInputFiles(PDF);
    await expect(submit).toBeEnabled({ timeout: 500 });
  }).toPass();
  await submit.click();
  await expect(page.getByRole("heading", { name: /course entries matched/ })).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Open imported plan" }).click();
  await expect(page).toHaveURL(/\/plan\/autosave$/);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await expect(page.locator("main h1:visible")).toBeFocused();
  await expect.poll(async () => courseCount((await stored(page))!)).toBeGreaterThan(0);
  const before = courseCount((await stored(page))!);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  expect(courseCount((await stored(page))!)).toBe(before);
});

test("After Replace, going back and opening /plan/new again is not stuck on the old page state", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}, "Old plan to replace"));
  await page.goto("/plans");
  await page.locator('a[href="/plan/new"]:visible').first().click();
  await page.getByRole("button", { name: "Replace autosave and start a plan" }).click();
  await expect(page).toHaveURL(/\/plan\/autosave$/);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/plans$/);
  await page.locator('a[href="/plan/new"]:visible').first().click();
  await expect(page).toHaveURL(/\/plan\/new$/);
  await expect(page.getByText("Starting your plan…")).toHaveCount(0);
  const replace = page.getByRole("button", { name: "Replace autosave and start a plan" });
  await expect(replace).toBeEnabled();
  await replace.click();
  await expect(page).toHaveURL(/\/plan\/autosave$/);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
});

test("After Open imported plan, going back and opening /plan/import again is usable", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}, "Old plan to replace"));
  await page.goto("/plans");
  await page.locator('a[href="/plan/import"]:visible').first().click();
  const input = page.getByLabel("Unofficial transcript PDF");
  const submit = page.getByRole("button", { name: "Find my courses" });
  await expect(async () => {
    await input.setInputFiles(PDF);
    await expect(submit).toBeEnabled({ timeout: 500 });
  }).toPass();
  await submit.click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Open imported plan" }).click();
  await expect(page).toHaveURL(/\/plan\/autosave$/);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/plans$/);
  await page.locator('a[href="/plan/import"]:visible').first().click();
  await expect(page).toHaveURL(/\/plan\/import$/);
  // Whether the page is fresh or restored, uploading again must lead to an enabled Open button.
  await expect(async () => {
    await page.getByLabel("Unofficial transcript PDF").setInputFiles(PDF);
    await expect(page.getByRole("button", { name: "Find my courses" })).toBeEnabled({ timeout: 500 });
  }).toPass();
  await page.getByRole("button", { name: "Find my courses" }).click();
  await page.getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: "Open imported plan" })).toBeEnabled();
});
