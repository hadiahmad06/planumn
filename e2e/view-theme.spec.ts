import { COURSES, expect, freshTerms, openSeeded, seededPlan, test } from "./fixtures";

/** Season labels and the theme setting in View (Hadi's Claude, 2026-12-14). */
const [fall] = freshTerms();
const plan = () => seededPlan({ [fall]: [COURSES.csci1933.id] });
const root = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.dataset.theme);

for (const theme of ["light", "dark"] as const) {
  test(`seasons layout: FALL / SPRING / SUMMER labels are >= 14px semibold and visible (${theme}, 1280)`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((t) => {
      try {
        localStorage.setItem("planumn:theme:v1", t);
        localStorage.setItem("planumn:display-settings", JSON.stringify({ state: { layout: "seasons" }, version: 0 }));
      } catch {}
    }, theme);
    await openSeeded(page, plan());
    expect(await root(page)).toBe(theme);
    for (const name of ["fall", "spring", "summer"]) {
      const label = page.locator("span.uppercase", { hasText: new RegExp(`^${name}$`) });
      await expect(label).toBeVisible();
      const style = await label.evaluate((e) => ({ size: parseFloat(getComputedStyle(e).fontSize), weight: Number(getComputedStyle(e).fontWeight) }));
      expect(style.size).toBeGreaterThanOrEqual(14);
      expect(style.weight).toBeGreaterThanOrEqual(600);
    }
  });
}

test("theme from the View popover updates <html>, persists across reload, and Settings reflects it", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, plan());
  await page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: "View" }).click();
  const theme = page.getByRole("group", { name: "Theme" });
  await expect(theme.getByRole("radio", { name: "System" })).toBeChecked();
  await theme.getByRole("radio", { name: "Dark" }).check({ force: true });
  expect(await root(page)).toBe("dark");
  await page.reload();
  expect(await root(page)).toBe("dark");
  await page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("group", { name: "Theme" }).getByRole("radio", { name: "Dark" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const appearance = page.getByRole("group", { name: "Appearance" });
  await expect(appearance.getByRole("radio", { name: "Dark" })).toBeChecked();
  await appearance.getByRole("radio", { name: "Light" }).check();
  expect(await root(page)).toBe("light");
});

test("phone: More > View options reaches the theme control; arrow keys change it", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openSeeded(page, plan());
  await page.getByRole("button", { name: "More plan actions" }).click();
  await page.getByRole("menuitem", { name: "View options" }).click();
  const status = page.getByRole("group", { name: "Plan status" });
  await expect(status.getByRole("button", { name: "View" })).toBeFocused();
  await page.keyboard.press("Enter");
  const theme = page.getByRole("group", { name: "Theme" });
  await theme.getByRole("radio", { name: "System" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(await root(page)).toBe("dark");
});
