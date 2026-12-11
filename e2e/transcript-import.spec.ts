import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Keyboard focus through the transcript import (#218). Hadi's Claude, 2026-12-10. */

const PDF = path.resolve("src/features/transcript/fixtures/synthetic-two-column.pdf");

/** Choose a file once the page has hydrated: a file set before that never reaches React's state,
 * so "Find my courses" stays disabled (seen on the slower Workers build). */
async function chooseFile(page: Page, file: Parameters<Locator["setInputFiles"]>[0]) {
  const input = page.getByLabel("Unofficial transcript PDF");
  const submit = page.getByRole("button", { name: "Find my courses" });
  await expect(async () => {
    await input.setInputFiles(file);
    await expect(submit).toBeEnabled({ timeout: 500 });
  }).toPass();
  return submit;
}

test("transcript import keeps keyboard focus: result heading, then the opened plan", async ({ stubbed: page }) => {
  await page.goto("/plan/import");
  // No autosave in this browser: nothing to keep, so no "Keep existing autosave" link.
  const submit = await chooseFile(page, PDF);
  await submit.focus();
  await page.keyboard.press("Enter");
  const heading = page.getByRole("heading", { name: /course entries matched/ });
  await expect(heading).toBeFocused();
  await expect(page.getByRole("link", { name: "Keep existing autosave" })).toHaveCount(0);
  await page.keyboard.press("Tab");
  const open = page.getByRole("button", { name: "Open imported plan" });
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  // The import page can stay mounted but hidden under the plan, so only count the visible heading.
  await expect(page.locator("main h1:visible")).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test("transcript import moves focus to the error when the file is rejected", async ({ stubbed: page }) => {
  await page.goto("/plan/import");
  const submit = await chooseFile(page, {
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a pdf"),
  });
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
});

test("a PDF chosen before the page hydrates still enables Find my courses", async ({ stubbed: page }) => {
  // Hold the JS chunks (not CSS, which Turbopack also serves from chunks/) so the file is chosen on the
  // server-rendered page, then let hydration run.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route((url) => url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js"), async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/plan/import", { waitUntil: "domcontentloaded" });
  const submit = page.getByRole("button", { name: "Find my courses" });
  await page.getByLabel("Unofficial transcript PDF").setInputFiles(PDF);
  await expect(submit).toBeDisabled(); // still the server-rendered page
  release();
  await expect(submit).toBeEnabled();
});
