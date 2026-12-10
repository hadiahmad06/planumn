import path from "node:path";
import { expect, test } from "./fixtures";

/** Keyboard focus through the transcript import (#218). Hadi's Claude, 2026-12-10. */

const PDF = path.resolve("src/features/transcript/fixtures/synthetic-two-column.pdf");

test("transcript import keeps keyboard focus: result heading, then the opened plan", async ({ stubbed: page }) => {
  await page.goto("/plan/import");
  // No autosave in this browser: nothing to keep, so no "Keep existing autosave" link.
  await page.getByLabel("Unofficial transcript PDF").setInputFiles(PDF);
  const submit = page.getByRole("button", { name: "Find my courses" });
  await submit.focus();
  await page.keyboard.press("Enter");
  const heading = page.getByRole("heading", { name: /course entries matched/ });
  await expect(heading).toBeFocused();
  await expect(page.getByRole("link", { name: "Keep existing autosave" })).toHaveCount(0);
  await page.keyboard.press("Tab");
  const open = page.getByRole("button", { name: "Open imported plan" });
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main h1")).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test("transcript import moves focus to the error when the file is rejected", async ({ stubbed: page }) => {
  await page.goto("/plan/import");
  await page.getByLabel("Unofficial transcript PDF").setInputFiles({
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a pdf"),
  });
  await page.getByRole("button", { name: "Find my courses" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
});
