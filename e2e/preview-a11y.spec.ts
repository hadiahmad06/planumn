import type { Locator, Page } from "@playwright/test";
import { card, COURSES, expect, freshTerms, label, openSeeded, seededPlan, test } from "./fixtures";

/**
 * Course preview keyboard behaviour (#141, #144). Written by Hadi's Claude (a11y worker, 2026-12-07).
 * Opening a preview moves focus into it, Close is a few Tabs away, and Escape or Close returns focus to
 * the card (or search result) that opened it. Card click is the opener here; keyboard-opening a card is #140.
 */
const [fall] = freshTerms();
const course = COURSES.csci2041;

/** Click a card, then park the pointer elsewhere so closing the pinned panel doesn't bring up the hover preview. */
async function openByClick(page: Page, opener: Locator) {
  await opener.click();
  await page.mouse.move(1, 1);
}

test("opening a preview moves focus in, Close is reachable quickly, Escape returns focus to the card", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const opener = card(page, fall, course);
  await openByClick(page, opener);
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();

  // Tab reaches Close within a handful of presses, not 34.
  const close = dialog.getByRole("button", { name: "Close preview" });
  let presses = 0;
  while (!(await close.evaluate((el) => el === document.activeElement)) && presses < 6) {
    await page.keyboard.press("Tab");
    presses++;
  }
  await expect(close).toBeFocused();
  expect(presses).toBeLessThanOrEqual(4);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("Close button returns focus to the card, and Escape works while focus is still on the card", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const opener = card(page, fall, course);
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });

  await openByClick(page, opener);
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await openByClick(page, opener);
  await expect(dialog).toBeFocused();
  await opener.focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("a preview opened from a search result returns focus to the search box", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}));
  const search = page.getByRole("combobox", { name: "Search courses" });
  await search.fill(course.code);
  await expect(page.getByRole("option").filter({ hasText: course.title })).toBeVisible();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(search).toBeFocused();
});

test("the preview layer is valid ARIA: labelled dialog, no aria-label on a generic div, one banner, one h1", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await openByClick(page, card(page, fall, course));
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => [el.tagName, el.getAttribute("aria-modal")])).toEqual(["DIV", "false"]);
  await expect(page.locator("div[aria-label='Course previews']")).toHaveCount(0);
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});

// #140, #145, #146 (Hadi's Claude, 2026-12-08): planned-course card keyboard, name and target size.
test("Enter on a card opens its preview; Shift+Space starts a keyboard drag with named announcements", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const opener = card(page, fall, course);
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await opener.focus();
  await page.keyboard.press("Shift+Space");
  const live = page.locator("[id^='DndLiveRegion']");
  await expect(live).toContainText(`${course.code} is over ${label(fall)}`);
  await expect(live).not.toContainText("pc:");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("card accessible name carries code, credits and title", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const name = await card(page, fall, course).getAttribute("aria-label");
  expect(name).toMatch(new RegExp(`^${course.code}.*\\d+ cr, ${course.title}`));
});

test.describe("375px targets", () => {
  test.use({ viewport: { width: 375, height: 700 } });
  test("kebabs and card controls are at least 24x24", async ({ stubbed: page }) => {
    await openSeeded(page, seededPlan({ [fall]: [course.id] }));
    for (const b of await page.getByRole("button", { name: /options$/ }).all()) {
      const box = await b.boundingBox();
      if (box) { expect(box.width).toBeGreaterThanOrEqual(24); expect(box.height).toBeGreaterThanOrEqual(24); }
    }
  });
});

test("move arrows and remove button are at least 24x24 (desktop)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await card(page, fall, course).hover();
  for (const b of [page.getByRole("button", { name: /Move later/ }), page.getByRole("button", { name: "Remove course" })]) {
    const box = await b.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(24);
    expect(box!.height).toBeGreaterThanOrEqual(24);
  }
});

// #171 (Hadi's Claude, 2026-12-08): a mouse click on "Add to <term>" in the preview's "+" menu must add the course.
test("preview '+' menu: a mouse click on 'Add to <term>' adds the course and closes the menu", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2011.id] }));
  const search = page.getByRole("combobox", { name: "Search courses" });
  await search.fill(course.code);
  await page.getByRole("option").filter({ hasText: course.title }).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: `Add ${course.code} to a semester` }).click();
  await page.getByRole("menuitem", { name: `Add to ${label(fall)}` }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(card(page, fall, course)).toBeVisible();
});
