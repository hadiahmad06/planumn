import { card, COURSES, expect, freshTerms, label, openSeeded, PROGRAM, seededPlan, semester, test, throwTestError } from "./fixtures";

/** A3 smoke test, mobile viewport (Hadi's Claude, 2026-11-22). Runs in the "mobile" project (Pixel 7). */

const [fall, spring] = freshTerms();

test("mobile: the rail section and the schedule render", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));

  // No side rail below 768px; requirements are a collapsible section above the schedule.
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const toggle = page.getByRole("button", { name: /^Requirements/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { name: PROGRAM.name })).toBeVisible();
  await expect(page.getByText("Lower division core")).toBeVisible();

  // Schedule: one column per year row, with the seeded course and an empty semester.
  await expect(semester(page, fall)).toBeVisible();
  await expect(card(page, fall, COURSES.csci2041)).toBeVisible();
  await expect(semester(page, spring).getByText("Add from search or Requirements")).toBeVisible();
  await expect(page.getByRole("button", { name: `Select ${label(spring)}: + and Enter add courses here` })).toBeVisible();
});

test("mobile: the error page fits the screen and keeps its actions", async ({ stubbed: page }) => {
  // L6 (Hadi's Claude, 2026-11-22).
  await page.goto("/info/error-check");
  const alert = page.getByRole("alert", { name: "This page hit a snag" });
  await throwTestError(page, alert);
  await expect(alert.getByRole("heading", { name: "This page hit a snag" })).toBeVisible();
  await expect(alert.getByRole("button", { name: "Try again" })).toBeInViewport();
  await expect(alert.getByRole("link", { name: "Go to the home page" })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("mobile: a semester's workload tip opens on tap and closes on a second tap (touch, no hover)", async ({ stubbed: page }) => {
  // L16 (Hadi's Claude, 2026-12-07): info/warning tooltips used to be hover-only `title=`s.
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const tip = semester(page, fall).locator("[data-info-tip]").first();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveAttribute("aria-expanded", "false");
  await tip.tap();
  await expect(tip).toHaveAttribute("aria-expanded", "true");
  const popup = page.getByRole("status").filter({ hasText: /A rough signal from past grades|No workload rating/ });
  await expect(popup).toBeVisible();
  await expect(popup).toBeInViewport();
  await tip.tap();
  await expect(popup).toHaveCount(0);
  // Tapping elsewhere also dismisses it.
  await tip.tap();
  await expect(popup).toBeVisible();
  await page.touchscreen.tap(2, 2);
  await expect(popup).toHaveCount(0);
});

// 812x375 is phone landscape (#176): the desktop sidebar layout, so the toolbar wraps below `lg` too.
for (const [width, height] of [[320, 812], [375, 812], [414, 812], [812, 375]]) {
  test(`mobile: every plan action fits at ${width}x${height} without sideways scroll (#147, #176)`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height });
    await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
    const actions = page.getByRole("group", { name: "Plan actions" });
    await expect(actions).toBeVisible();
    const targets = [
      actions.getByRole("button", { name: "Export PDF" }),
      actions.getByRole("button", { name: "Catalog updates" }),
      actions.getByRole("button", { name: "Share snapshot" }),
      actions.getByRole("button", { name: "Autofill" }),
      actions.getByRole("button", { name: /\/120 cr/ }),
      actions.getByRole("button", { name: "View" }),
    ];
    for (const t of targets) {
      await expect(t).toBeInViewport({ ratio: 1 });
      const box = await t.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(24);
    }
    const m = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      view: window.innerWidth,
      main: document.querySelector("main")!.scrollWidth - document.querySelector("main")!.clientWidth,
    }));
    expect(m.doc).toBe(m.view);
    expect(m.main).toBeLessThanOrEqual(0);
  });
}

test("mobile: tapping a low search result opens its semester picker in view", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  await page.getByRole("combobox", { name: "Search courses" }).fill("CSCI");
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  const last = options.last();
  await last.scrollIntoViewIfNeeded();
  const name = (await last.locator("span").first().textContent())!;
  await last.tap();
  const picker = page.getByRole("group", { name: `Add ${name} to which semester?` });
  await expect(picker).toBeVisible();
  await expect(picker).toBeInViewport({ ratio: 1 });
  await expect(picker.getByText(`Add ${name} to…`)).toBeVisible();
});

for (const closeWith of ["Escape", "tap outside"] as const) {
  test(`mobile: adding from the picker then closing the dropdown (${closeWith}) keeps the editor (#168)`, async ({ stubbed: page }) => {
    // Hadi's Claude, 2026-12-08.
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/plan/new");
    const search = page.getByRole("combobox", { name: "Search courses" });
    await search.fill(COURSES.csci2041.code);
    const option = page.getByRole("option").first();
    await expect(option).toBeVisible();
    await option.tap();
    const picker = page.getByRole("group", { name: /^Add .* to which semester\?$/ });
    await expect(picker).toBeVisible();
    await picker.getByRole("button").first().tap();
    await expect(picker.getByRole("status")).toContainText("Added to");
    if (closeWith === "Escape") await page.keyboard.press("Escape");
    else await page.touchscreen.tap(5, 600); // below the dropdown (max-h 60vh), over the editor
    await expect(page.getByRole("option")).toHaveCount(0);
    await expect(page.getByText("The plan could not be displayed")).toHaveCount(0);
    await expect(search).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("mobile: a course card's warning icon has a tap target of at least 24x24 (WCAG 2.5.8)", async ({ stubbed: page }) => {
  // CSCI 2041 has a fall-only offering history in the stub, so a spring placement carries a warning.
  await openSeeded(page, seededPlan({ [spring]: [COURSES.csci2041.id] }));
  const tip = semester(page, spring).locator("[data-info-tip]").filter({ hasText: /hasn't run in Spring/ });
  await expect(tip).toBeVisible();
  const box = await tip.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(24);
  expect(box!.height).toBeGreaterThanOrEqual(24);
});
