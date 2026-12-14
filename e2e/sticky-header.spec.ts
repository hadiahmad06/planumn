import { COURSES, expect, freshTerms, openSeeded, PROGRAM, PROGRAM_FIXTURE, seededPlan, test } from "./fixtures";

/**
 * Sticky plan header and collapsible rail programs (Hadi's Claude, 2026-12-14).
 * The schedule scrolls inside <main>, below the 56px TopBar; the header must stay pinned right under the bar.
 */
const [fall] = freshTerms();
const TOP_BAR = 56;

test("the plan header stays pinned under the top bar while the schedule scrolls (1280x800)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const header = page.locator("[data-plan-header]");
  const main = page.locator("main");
  const subline = page.getByText(/\d+ courses?/).first();
  await expect(subline).toBeVisible();
  const before = (await header.boundingBox())!;
  expect(before.y).toBeGreaterThanOrEqual(TOP_BAR - 1);

  await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(200);
  await expect(header).toHaveAttribute("data-stuck", "true");
  const after = (await header.boundingBox())!;
  expect(Math.abs(after.y - TOP_BAR)).toBeLessThanOrEqual(1);
  // Condensed: shorter than at the top, with the actions and chip row still reachable.
  expect(after.height).toBeLessThan(before.height);
  await expect(page.getByRole("button", { name: "Autofill my plan" })).toBeInViewport();
  await expect(page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: "View" })).toBeInViewport();
  // The View menu opens above the header and the cards, not clipped by it.
  await page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // Back at the top it expands again, at the same place as before.
  await main.evaluate((el) => el.scrollTo(0, 0));
  await expect(header).not.toHaveAttribute("data-stuck", "true");
  expect((await header.boundingBox())!.height).toBeCloseTo(before.height, 0);
});

test("focusing a card far down the page leaves it clear of the sticky header", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const header = page.locator("[data-plan-header]");
  await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.getByRole("button", { name: "Add year" }).focus();
  await page.getByRole("button", { name: /^CSCI 1933, / }).focus();
  const h = (await header.boundingBox())!;
  const card = (await page.getByRole("button", { name: /^CSCI 1933, / }).boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(h.y + h.height - 1);
});

test("phone: only a compact title row sticks, with the actions in reach (375x700)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const header = page.locator("[data-plan-header]");
  const full = (await header.boundingBox())!;
  await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(header).toHaveAttribute("data-stuck", "true");
  const box = (await header.boundingBox())!;
  expect(Math.abs(box.y - TOP_BAR)).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThan(full.height);
  expect(box.height).toBeLessThan(110);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Autofill my plan" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "More plan actions" })).toBeInViewport();
  // The chip row scrolls away on phones.
  await expect(page.getByRole("group", { name: "Plan status" })).not.toBeInViewport();
});

test("a program in the requirements rail collapses, keeps its progress, and stays collapsed after a reload", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const rail = page.getByRole("complementary");
  const toggle = rail.getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const body = page.locator(`#program-${PROGRAM.id}-requirements`);
  await expect(toggle).toHaveAttribute("aria-controls", `program-${PROGRAM.id}-requirements`);
  await expect(body).toBeVisible();
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(24);

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(body).toBeHidden();
  // The count stays visible beside the heading.
  await expect(rail.getByRole("heading", { name: PROGRAM_FIXTURE.name }).locator("xpath=..").getByText(/^\d+\/\d+$/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("complementary").getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(`#program-${PROGRAM.id}-requirements`)).toBeHidden();

  await page.getByRole("complementary").getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true }).click();
  await expect(page.locator(`#program-${PROGRAM.id}-requirements`)).toBeVisible();
});
