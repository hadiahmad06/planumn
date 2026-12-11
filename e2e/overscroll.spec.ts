import { COURSES, expect, freshTerms, openSeeded, seededPlan, test } from "./fixtures";

/** The plan editor scrolls inside its rail and schedule; the page itself never scrolls past its end.
 * sr-only labels deep in the rail used to escape the rail's scroll area and stretch the page. Hadi's Claude, 2026-12-11. */

const [fall] = freshTerms();

for (const viewport of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }, { width: 375, height: 812 }]) {
  test(`the plan page itself doesn't scroll at ${viewport.width}px`, async ({ stubbed: page }) => {
    await page.setViewportSize(viewport);
    await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
    // Wait for the program's requirements to render in the rail.
    await expect(page.getByText(/requirements? met|\d+\/\d+ requirements/).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
