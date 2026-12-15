import { card, COURSES, expect, freshTerms, openSeeded, seededPlan, semester, test } from "./fixtures";
import { withKeyboardDiagnostics } from "./keyboardDiagnostics";

/** Drop-target highlight over a populated semester (#187). Hadi's Claude, 2026-12-08. */

const [fall, spring] = freshTerms();
const highlighted = /bg-accent-soft\/60/;

test("a semester is highlighted while a dragged course is over one of its cards", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id], [spring]: [COURSES.csci1933.id, COURSES.csci2011.id] }));
  const from = (await card(page, fall, COURSES.csci2041).boundingBox())!;
  const over = (await card(page, spring, COURSES.csci1933).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, { steps: 20 });
  await expect(semester(page, spring)).toHaveClass(highlighted);
  await expect(semester(page, fall)).not.toHaveClass(highlighted);
  await page.mouse.up();
  await expect(semester(page, spring)).not.toHaveClass(highlighted);
  await expect(card(page, spring, COURSES.csci2041)).toBeVisible();
});

test("hovering a sibling card in the course's own semester is a reorder, not a highlighted drop", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [spring]: [COURSES.csci1933.id, COURSES.csci2011.id] }));
  const from = (await card(page, spring, COURSES.csci1933).boundingBox())!;
  const over = (await card(page, spring, COURSES.csci2011).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, { steps: 20 });
  await expect(semester(page, spring)).not.toHaveClass(highlighted);
  await page.mouse.up();
});

test("a keyboard drag highlights the semester it lands on, even over a card", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id], [spring]: [COURSES.csci1933.id, COURSES.csci2011.id] }));
  await withKeyboardDiagnostics(page, async () => {
    await card(page, fall, COURSES.csci2041).focus();
    await page.keyboard.press("Shift+Space");
    // Wait until dnd-kit has started the drag and computed the first target, or ArrowRight can land before the sensor is live (#249).
    await expect(page.locator("#planumn-announcer")).toContainText(`${COURSES.csci2041.code} is over`);
    await page.keyboard.press("ArrowRight");
    await expect(semester(page, spring)).toHaveClass(highlighted);
    await page.keyboard.press("Escape");
    await expect(semester(page, spring)).not.toHaveClass(highlighted);
  });
});
