import { card, COURSES, freshTerms, openSeeded, seededPlan, test, expect } from "./fixtures";

/**
 * A course card's context menu has no trigger button, so a preview or dialog opened from it must return focus to the card
 * itself (Hadi's Claude, 2026-12-15, follow-up to #284). Before this, document.activeElement was <body> after closing.
 */
const [fall] = freshTerms();
const course = COURSES.csci2041;

test("keyboard: Shift+F10 on a card > Details > Escape returns focus to the card", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const opener = card(page, fall, course);
  await opener.focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu");
  // Chromium's synthesized contextmenu from Shift+F10 is not delivered by CDP key events on every platform: send the event it would, at the focused element.
  if (!(await menu.isVisible())) await opener.dispatchEvent("contextmenu", { bubbles: true, cancelable: true, button: 0, clientX: 0, clientY: 0 });
  await menu.getByRole("menuitem", { name: "Details" }).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  await page.mouse.move(1, 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("keyboard: the ContextMenu key and Enter on Details return focus to the card on Close", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const opener = card(page, fall, course);
  await opener.focus();
  await page.keyboard.press("ContextMenu");
  const menu = page.getByRole("menu");
  if (!(await menu.isVisible())) await opener.dispatchEvent("contextmenu", { bubbles: true, cancelable: true, button: 0, clientX: 0, clientY: 0 });
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("mouse: right-click a card > Details > Escape returns focus to the card", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const opener = card(page, fall, course);
  await opener.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Details" }).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  await page.mouse.move(1, 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
