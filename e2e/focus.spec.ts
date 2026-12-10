import { COURSES, expect, freshTerms, openSeeded, seededPlan, test } from "./fixtures";

/** Focus return for modals and the search box (#174), desktop. Hadi's Claude, 2026-12-08. */

const [fall] = freshTerms();

for (const name of ["Share snapshot", "Catalog updates", "Autofill"]) {
  for (const closeWith of ["Escape", "Close dialog"] as const) {
    test(`${name} dialog returns focus to its button on ${closeWith}`, async ({ stubbed: page }) => {
      await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
      const opener = page.getByRole("main").getByRole("button", { name, exact: false });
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

// The placeholder dialog focuses its Name field on open; closing must still return focus to the opener (#216).
for (const closeWith of ["Escape", "Cancel", "Add placeholder"] as const) {
  test(`Add placeholder dialog focuses Name and returns focus to its button on ${closeWith}`, async ({ stubbed: page }) => {
    await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
    const opener = page.getByRole("main").getByRole("button", { name: /Add placeholder/ }).first();
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Name")).toBeFocused();
    if (closeWith === "Escape") await page.keyboard.press("Escape");
    else {
      if (closeWith === "Add placeholder") await dialog.getByLabel("Name").fill("Free elective");
      await dialog.getByRole("button", { name: closeWith, exact: true }).click();
    }
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}
