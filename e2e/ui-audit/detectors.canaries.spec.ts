import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { detector as axe } from "./detectors/axe";
import { detector as c } from "./detectors/c";
import { detector as d } from "./detectors/d";
import { detector as keyboard } from "./detectors/keyboard";
import type { Cell, Detector, Finding } from "./types";

/**
 * Canaries for the C, D, axe and keyboard detectors (docs/agent/ui-audit-plan.md §5, "Detectors must show they can fail";
 * Hadi's Claude, 2026-12-14). Each page under `./canaries/` is static HTML, loaded with `page.setContent` (never served by
 * the app) and seeds one defect, plus `clean.html`, a control that none of the four detectors may flag. A detector that
 * silently stops matching fails here. Runs in the `ui-audit` project; needs no server (the pages make no requests).
 */
const dir = join(dirname(fileURLToPath(import.meta.url)), "canaries");

const cell: Cell = {
  id: "canary",
  page: "editor",
  plan: "smoke",
  theme: "light",
  width: 1280,
  layout: "years",
  hideSummers: false,
  hidePastYears: false,
  hideCompleted: false,
  who: "signed-out",
  touch: false,
  reducedMotion: false,
  zoom200: false,
  forcedColors: false,
};

async function open(page: Page, file: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(readFileSync(join(dir, file), "utf8"));
}

const detectors: Record<string, Detector> = { C: c, D: d, axe, keyboard };

/** [canary file, detector, what its finding says]. */
const DEFECTS: [string, keyof typeof detectors, RegExp][] = [
  ["c-small-heading.html", "C", /Heading "Notes" is 10px, under 12px/],
  ["c-tall-panel.html", "C", /Panel "Tall panel" is open by default and 7\d% of the 800px viewport/],
  ["d-long-list.html", "D", /ul "Everything" is 3\.\d viewports tall/],
  ["axe-contrast.html", "axe", /axe color-contrast \(serious\)/],
  ["kb-trap.html", "keyboard", /Focus is trapped/],
  ["kb-no-outline.html", "keyboard", /No visible focus indicator on button "No ring"/],
  ["kb-covered.html", "keyboard", /Focused button "Hidden under header" is covered by a fixed or sticky element/],
  ["kb-escape.html", "keyboard", /Escape does not close what "Menu stays open" opened/],
  ["kb-escape.html", "keyboard", /After Escape closes what "Menu loses focus" opened, focus does not return to it/],
];

for (const [file, name, expected] of DEFECTS) {
  test(`${name} flags ${file}: ${expected.source.slice(0, 50)}`, async ({ page }) => {
    await open(page, file);
    const findings = await detectors[name](page, cell);
    expect(findings.map((f) => f.summary), `${name} findings on ${file}`).toEqual(expect.arrayContaining([expect.stringMatching(expected)]));
    for (const f of findings) expect(f.kind).toBe(name);
  });
}

test("none of C, D, axe or keyboard flags the clean control", async ({ page }) => {
  await open(page, "clean.html");
  const all: Finding[] = [];
  for (const [name, run] of Object.entries(detectors)) all.push(...(await run(page, cell)).map((f) => ({ ...f, summary: `[${name}] ${f.summary}` })));
  expect(all.map((f) => f.summary)).toEqual([]);
});

test("the defect canaries each trip only their own kind", async ({ page }) => {
  // A canary that trips unrelated detectors would hide a detector that stopped working; check the cross terms that matter.
  await open(page, "c-small-heading.html");
  expect(await d(page, cell)).toEqual([]);
  expect((await axe(page, cell)).filter((f) => f.data?.rule === "color-contrast")).toEqual([]);
  await open(page, "d-long-list.html");
  expect((await c(page, cell)).filter((f) => f.data?.rule === "small-label")).toEqual([]);
});

test("keyboard is skipped on touch cells", async ({ page }) => {
  await open(page, "kb-trap.html");
  expect(await keyboard(page, { ...cell, touch: true })).toEqual([]);
});
