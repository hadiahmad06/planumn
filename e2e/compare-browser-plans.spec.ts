import { COURSES, expect, freshTerms, openSeeded, seededPlan, test } from "./fixtures";

/**
 * PR 3 of docs/agent/local-plans-design.md (Hadi's Claude, 2026-12-11): plan comparison accepts plans saved in
 * the browser. Signed-in flows (Back up, Back up all) need a Supabase project, which this suite
 * deliberately runs without; they are covered by src/features/plans/backup.test.ts.
 */

test("compare works signed out with plans saved in the browser, and duplicates in the browser", async ({ stubbed: page }) => {
  const [fall] = freshTerms();
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }, "Plan with algorithms"), "local-e2e-compare-a");
  // A second browser plan, written the way the app stores one.
  await page.evaluate(
    ([plan]) => {
      const id = "local-e2e-compare-b";
      localStorage.setItem(`planumn:plan:${id}`, JSON.stringify({ ...JSON.parse(plan), id }));
      const index = JSON.parse(localStorage.getItem("planumn:plans:v1") ?? "[]");
      localStorage.setItem(
        "planumn:plans:v1",
        JSON.stringify([...index, { id, title: "Plan with discrete", last_updated: new Date().toISOString(), deletion_scheduled_at: null }]),
      );
    },
    [JSON.stringify(seededPlan({ [fall]: [COURSES.csci2011.id] }, "Plan with discrete"))],
  );

  await page.goto("/plans/compare");
  await expect(page.getByRole("heading", { name: "Compare plans" })).toBeVisible();
  await expect(page.getByText("Comparing plans saved in your browser.")).toBeVisible();
  // No sign-in wall: both browser plans are choosable and compared.
  const left = page.getByLabel("Left plan");
  const right = page.getByLabel("Right plan");
  await expect(left.locator("optgroup[label='In your browser'] option")).toHaveCount(2);
  await left.selectOption({ label: "Plan with algorithms" });
  await right.selectOption({ label: "Plan with discrete" });
  await expect(page.getByText("Extra entry in this term").first()).toBeVisible();

  // Duplicating a browser plan makes another browser plan.
  await page.getByRole("button", { name: "Duplicate this plan" }).first().click();
  await expect(page).toHaveURL(/\/plan\/local\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toHaveValue("Plan with algorithms (copy)");
});

test("compare with no plans saved offers a new plan and sign in", async ({ stubbed: page }) => {
  await page.goto("/plans/compare");
  await expect(page.getByText("You have no active saved plans.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create a plan" })).toBeVisible();
});

test("at 1280px a My Plans row keeps room for its title: actions wrap instead of squeezing it", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({}, "A plan with a reasonably long title for the row"), "local-e2e-row-width");
  await page.goto("/plans");
  const link = page.getByRole("link", { name: "A plan with a reasonably long title for the row" });
  await expect(link).toBeVisible();
  const box = (await link.boundingBox())!;
  expect(box.width).toBeGreaterThan(300);
  expect(box.height).toBeLessThan(40); // one line, not wrapped word by word
  for (const name of ["Rename", "Duplicate", "Move to bin"]) {
    const b = (await page.getByRole("button", { name }).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(24);
  }
});
