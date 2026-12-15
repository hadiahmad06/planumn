import { COURSES, freshTerms, label, openSeeded, seededPlan, semester, test, expect } from "./fixtures";

/**
 * Dialogs opened from a menu item return focus to the menu's trigger button (Hadi's Claude, 2026-12-15, follow-up to #280-#283).
 * The menu item unmounts with the menu, so the opener Modal captured is gone; without this focus fell to <body>.
 */

const [fall] = freshTerms();

const CASES = [
  { item: /^Add placeholder/, dialog: /^Add placeholder|placeholder/i, closers: ["Escape", "Cancel", "Close dialog"] },
  { item: /^Register for this semester/, dialog: new RegExp(`^Register for ${label(fall)}`), closers: ["Escape", "Close dialog"] },
  { item: new RegExp(`^Remove ${label(fall)}`), dialog: new RegExp(`^Remove ${label(fall)}\\?`), closers: ["Escape", "Cancel"] },
] as const;

for (const c of CASES) {
  for (const closer of c.closers) {
    test(`semester menu "${c.item.source}" dialog returns focus to the "..." button on ${closer}`, async ({ stubbed: page }) => {
      await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
      const trigger = semester(page, fall).getByRole("button", { name: `${label(fall)} options` });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: c.item }).click();
      const dialog = page.getByRole("dialog", { name: c.dialog });
      await expect(dialog).toBeVisible();
      if (closer === "Escape") await page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: closer, exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });
  }
}

// #282's rule still holds: focus the user (or a fast script) already moved elsewhere is not pulled back.
test("a dialog opened from a menu does not steal focus the user already moved elsewhere", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const trigger = semester(page, fall).getByRole("button", { name: `${label(fall)} options` });
  await trigger.click();
  await page.getByRole("menuitem", { name: /^Add placeholder/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  const search = page.getByRole("combobox", { name: "Search courses" });
  await search.focus();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(search).toBeFocused();
});

// The phone plan header's More menu opens Catalog updates (a Modal) from a menu item.
test("More menu > Catalog updates returns focus to the More button on Escape (phone)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const more = page.getByRole("button", { name: "More plan actions" });
  await more.click();
  await page.getByRole("menuitem", { name: /Catalog updates/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
});

// The account menu's Settings item opens a Modal too.
test("Account menu > Settings returns focus to the account button on Escape", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const account = page.getByRole("button", { name: /account menu/i }).first();
  await account.click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(account).toBeFocused();
});
