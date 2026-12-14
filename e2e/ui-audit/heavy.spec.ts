import { planTermLabel } from "../../src/domain/plan";
import { seasonOf } from "../../src/domain/terms";
import { expect, heavy1, heavy2, MATH_MINOR, openHeavy, test, type HeavyFixture } from "./fixtures";
import { semester } from "../fixtures";

/**
 * Smoke specs for the UI audit's two heavy fixtures (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §4).
 * Each proves a fixture opens in the editor offline with every semester, its programs in the rail, and its prior
 * credit visible. The detectors that use the fixtures come later (plan step 2). Runs in the `ui-audit` project.
 */
const PRIOR = "Prior credit (AP, IB, transfer)";

async function expectRenders(page: import("@playwright/test").Page, fx: HeavyFixture) {
  const prior = fx.plan.semesters.find((s) => s.kind === "prior")!;
  const priorCourses = prior.courses.length;
  const slots = fx.plan.semesters.reduce((n, s) => n + (s.placeholders?.length ?? 0), 0);

  // The plan's title is in the header's title field in full (the box truncates what it shows, not its value).
  await expect.poll(() => page.locator("input").evaluateAll((els, t) => els.some((e) => (e as HTMLInputElement).value === t), fx.plan.title)).toBe(true);

  // Every semester that isn't hidden by the View settings is on the page; hidden seasons are not.
  for (const term of fx.terms) {
    const region = semester(page, term);
    if (fx.display.hiddenSeasons.includes(seasonOf(term))) await expect(region).toHaveCount(0);
    else await expect(region).toBeVisible();
  }

  // Programs: a rail heading for each program with a definition. Their requirement counts load from the stub.
  for (const program of Object.values(fx.programs)) await expect(page.getByText(program.name, { exact: true }).first()).toBeVisible();

  // Prior credit: a region of its own with every item (courses and placeholders), not labelled as a term.
  const priorRegion = page.getByRole("region", { name: PRIOR, exact: true });
  await expect(priorRegion).toBeVisible();
  await expect(priorRegion.locator("ul > li")).toHaveCount(fx.priorItems);
  expect(planTermLabel(fx.plan, prior.index)).toBe("prior credit");

  // The plan's totals: courses (prior credit included) and slots.
  await expect(page.getByText(new RegExp(`${priorCourses + fx.courseCount} courses \\+ ${slots} slots`))).toBeVisible();
}

test.describe("heavy fixtures open in the editor", () => {
  test("heavy 1: EE + CS double major, 5 years, 9 prior-credit items", async ({ stubbed: page }) => {
    const fx = await heavy1();
    expect(fx.terms).toHaveLength(15);
    expect(fx.courseCount).toBeGreaterThanOrEqual(54);
    expect(fx.plan.programs).toHaveLength(3);
    expect(fx.plan.title.length).toBeGreaterThan(150);
    // Past, in progress, registered and future terms all exist, and each lock state is used in each period.
    const planned = fx.plan.semesters.filter((s) => s.kind !== "prior");
    expect(planned.some((s) => s.index < fx.current && s.courses.some((c) => c.lock === "locked"))).toBe(true);
    expect(planned.find((s) => s.index === fx.current)?.courses.some((c) => c.lock === "locked")).toBe(true);
    expect(planned.find((s) => s.index === fx.registered)?.courses.length).toBeGreaterThan(0);
    expect(planned.some((s) => s.index > fx.registered && s.courses.some((c) => c.lock === "locked"))).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openHeavy(page, fx);
    await expectRenders(page, fx);
    // The program with no definition on file is still in the rail's list (its definition answers 404).
    await expect(page.getByText(MATH_MINOR.name, { exact: true }).first()).toBeVisible();
  });

  test("heavy 2: CLA B.A. + minor, transfer credit, semester abroad, summers hidden", async ({ stubbed: page }) => {
    const fx = await heavy2();
    expect(fx.plan.semesters.some((s) => s.kind === "abroad")).toBe(true);
    expect(fx.plan.semesters.some((s) => seasonOf(s.index) === "summer" && s.courses.length > 0)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openHeavy(page, fx);
    await expectRenders(page, fx);
  });
});
