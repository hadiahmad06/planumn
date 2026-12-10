import { card, COURSES, expect, freshTerms, label, openSeeded, seededPlan, semester, test } from "./fixtures";

/**
 * Visible course and semester actions (card-ui batch, Hadi's Claude, 2026-12-10): course details have an
 * always-visible button, and Register / Add placeholder are buttons in the semester, not only menu items.
 */
const [fall, spring] = freshTerms();
const course = COURSES.csci2041;

test("every card has a visible 'Course details' button that opens the preview", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const info = semester(page, fall).getByRole("button", { name: `Course details for ${course.code}` });
  await expect(info).toBeVisible(); // no hover needed
  const box = (await info.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.height).toBeGreaterThanOrEqual(24);
  await info.click();
  await expect(page.getByRole("dialog", { name: `${course.code} preview` })).toBeVisible();
});

test("keyboard focus on a card reveals its move and remove controls", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await card(page, fall, course).focus();
  await expect(page.getByRole("button", { name: /Move later/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove course" })).toBeVisible();
});

test("a semester with courses has Register and Add placeholder buttons; an empty one has Add placeholder", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const register = semester(page, fall).getByRole("button", { name: `Register for ${label(fall)}` });
  await expect(register).toBeVisible();
  await register.click();
  await expect(page.getByRole("dialog", { name: `Register for ${label(fall)}` })).toBeVisible();
  await page.keyboard.press("Escape");
  await semester(page, fall).getByRole("button", { name: "Add placeholder" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  // Empty semester: no Register, but the drop zone offers a placeholder.
  await expect(semester(page, spring).getByRole("button", { name: /^Register/ })).toHaveCount(0);
  await expect(semester(page, spring).getByRole("button", { name: "Add placeholder" })).toBeVisible();
});

test("the preview shows grades and terms as headings, no disclosure widgets, and Lock / catalog are buttons", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await card(page, fall, course).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog.getByRole("heading", { name: "Grades by instructor" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Terms recorded" })).toBeVisible();
  await expect(dialog.locator("details > summary", { hasText: /Grades by instructor|Terms recorded/ })).toHaveCount(0);
  const lock = dialog.getByRole("button", { name: "Lock as taken" });
  expect((await lock.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  await lock.click();
  await expect(dialog.getByRole("button", { name: "Locked (taken)" })).toHaveAttribute("aria-pressed", "true");
  const catalog = dialog.getByRole("link", { name: /Open in the UMN catalog/ });
  if (await catalog.count()) {
    await expect(catalog).toHaveAttribute("target", "_blank");
    await expect(catalog).toHaveAttribute("rel", /noopener/);
  }
});
