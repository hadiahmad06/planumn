import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { detect as detectA } from "./detectors/a";
import { detect as detectB } from "./detectors/b";
import { detect as detectE } from "./detectors/e";
import type { Cell, Finding } from "./types";

/**
 * Canaries for detectors A, B and E (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5, "Detectors must show they can
 * fail"). `canaries/abe-defects.html` is a test-only page (never shipped) with one deliberate defect per kind; the detector
 * must flag it. `canaries/abe-clean.html` is the same page with the defects fixed; the detector must not flag it.
 */
const dir = join(process.cwd(), "e2e", "ui-audit", "canaries");
const cell: Cell = { id: "canary", page: "editor", plan: "smoke", theme: "light", width: 1024, layout: "years", hideSummers: false, hidePastYears: false, hideCompleted: false, who: "signed-out", touch: false, reducedMotion: false, zoom200: false, forcedColors: false };

async function load(page: Page, file: string) {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.setContent(readFileSync(join(dir, file), "utf8"));
}
async function scrollPage(page: Page, pos: "top" | "bottom") {
  await page.evaluate((pos) => {
    window.scrollTo(0, pos === "top" ? 0 : document.documentElement.scrollHeight);
    (window as unknown as { __audit: unknown }).__audit = { scroller: "page", pos };
  }, pos);
  await page.waitForTimeout(100);
}
const has = (found: Finding[], re: RegExp, severity: Finding["severity"] = "defect") => found.some((f) => re.test(f.summary) && f.severity === severity);

test.describe("canaries: detectors A, B, E flag a seeded defect and leave the clean control alone", () => {
  test("A flags sideways scroll, scroll past the end and the escaping absolute element", async ({ page }) => {
    await load(page, "abe-defects.html");
    const found = await detectA(page, cell);
    expect(has(found, /^The page scrolls sideways/), JSON.stringify(found.map((f) => f.summary))).toBe(true);
    expect(has(found, /^The page scrolls past its last content/)).toBe(true);
    expect(has(found, /^Absolutely positioned span\.sr-only is not clipped or positioned by its ancestor aside/)).toBe(true);
  });
  test("A leaves the clean control alone", async ({ page }) => {
    await load(page, "abe-clean.html");
    expect((await detectA(page, cell)).map((f) => f.summary)).toEqual([]);
  });

  test("B flags a popover covered by a fixed bar, and controls that scroll away", async ({ page }) => {
    await load(page, "abe-defects.html");
    await scrollPage(page, "top");
    const top = await detectB(page, cell);
    expect(has(top, /View popup is covered by/), JSON.stringify(top.map((f) => f.summary))).toBe(true);
    await load(page, "abe-defects.html");
    await scrollPage(page, "bottom");
    const bottom = await detectB(page, cell);
    for (const name of ["Plan title", "Autofill", "Plan check", "Requirements count", "View"]) expect(has(bottom, new RegExp(`^${name} is not in the viewport`)), `${name}: ${JSON.stringify(bottom.map((f) => f.summary))}`).toBe(true);
  });
  test("B leaves the clean control alone, at the top and scrolled to the bottom", async ({ page }) => {
    for (const pos of ["top", "bottom"] as const) {
      await load(page, "abe-clean.html");
      await scrollPage(page, pos);
      expect((await detectB(page, cell)).map((f) => f.summary), pos).toEqual([]);
    }
  });

  test("E flags a pointer-cursor element that is not interactive, a 16px button, and a button with no hover change", async ({ page }) => {
    await load(page, "abe-defects.html");
    const found = await detectE(page, cell);
    const all = JSON.stringify(found.map((f) => f.summary));
    expect(has(found, /^div\.fake shows a pointer cursor but is not interactive/), all).toBe(true);
    expect(has(found, /^Click target button\.tiny.* is under 24px/), all).toBe(true);
    expect(has(found, /^button\.tiny.* looks clickable but has no hover or focus style change/), all).toBe(true);
  });
  test("E leaves the clean control alone", async ({ page }) => {
    await load(page, "abe-clean.html");
    expect((await detectE(page, cell)).map((f) => f.summary)).toEqual([]);
  });
});
