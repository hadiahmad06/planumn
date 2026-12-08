import { COURSES, expect, freshTerms, openSeeded, seededPlan, test } from "./fixtures";

/** Focus return for modals and the search box (#174), desktop. Hadi's Claude, 2026-12-08. */

const [fall] = freshTerms();

for (const name of ["Share snapshot", "Catalog updates", "Autofill"]) {
  for (const closeWith of ["Escape", "Close dialog"] as const) {
    test(`${name} dialog returns focus to its button on ${closeWith}`, async ({ stubbed: page }) => {
      await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
      const opener = page.getByRole("group", { name: "Plan actions" }).getByRole("button", { name });
      await opener.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      if (closeWith === "Escape") await page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: "Close dialog" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
    });
  }
}

test("Escape in the course search closes the dropdown but keeps focus in the combobox", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  const search = page.getByRole("combobox", { name: "Search courses" });
  await search.fill("CSCI");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
});
