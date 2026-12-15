import { expect, freshTerms, semester, test } from "./fixtures";
import { hitAreas, openEditorWithSlot, smallText, sweepEditor, undersized } from "./targetSizes";

/**
 * Target and text size regression (Hadi's Claude, 2026-12-14; UI audit #266 semester header, #268, #269, #270;
 * policy from #271 Q2 and Q3). Every control in the top bar, plan header, search box, semester headers and dialogs
 * takes a click over at least 24x24 px (44x44 on touch: `mobile.spec.ts` runs the same sweep), and no structural
 * text in the plan header, top bar or semester headers is under 12 px. Fails on v2/main 692212c..de39ea0.
 */
const [, spring] = freshTerms();

test("every control in the top bar, plan header, search box and semester headers has a 24 px hit area", async ({ stubbed: page }) => {
  await openEditorWithSlot(page);
  expect(await sweepEditor(page, 24)).toEqual([]);
});

test("named controls: filters, Select, workload badge, remove placeholder are at least 24 px", async ({ stubbed: page }) => {
  await openEditorWithSlot(page);
  const named = [
    page.getByRole("button", { name: /^Search filters/ }),
    page.getByRole("button", { name: /^Select / }).first(),
    semester(page, spring).locator("[data-info-tip]").filter({ hasText: /light|moderate|heavy/ }),
    page.getByRole("button", { name: "Remove placeholder Lib Ed placeholder" }),
  ];
  for (const n of named) {
    const [h] = await hitAreas(n);
    expect(h, await n.evaluate((e) => e.outerHTML.slice(0, 80))).toBeTruthy();
    expect(h.min, `${h.name} hit ${h.hit}`).toBeGreaterThanOrEqual(24);
  }
});

test("a dialog's Close button has a 24 px hit area", async ({ stubbed: page }) => {
  await openEditorWithSlot(page);
  await semester(page, spring).getByRole("button", { name: "Add placeholder" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await undersized(dialog.getByRole("button", { name: "Close dialog" }), 24)).toEqual([]);
});

test("no text under 12 px in the top bar, plan header and semester headers", async ({ stubbed: page }) => {
  await openEditorWithSlot(page);
  const bad: string[] = [];
  for (const root of [page.locator("header.sticky.top-0"), page.locator("[data-plan-header]"), page.locator("main section[aria-label] > header"), page.locator("main section[aria-label] li[data-no-select]")]) {
    for (const el of await root.all()) bad.push(...(await smallText(el, 12)));
  }
  expect(bad).toEqual([]);
});

test("the 404 page has no Try again button, only the way home", async ({ stubbed: page }) => {
  await page.goto("/zzz-no-such-page");
  await expect(page.getByRole("heading", { name: "We couldn't find that page" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to the home page" })).toBeVisible();
  await expect(page.getByRole("button", { name: /try again/i })).toHaveCount(0);
  expect(await undersized(page.locator("main"), 24)).toEqual([]);
});

for (const path of ["/", "/info/contact", "/info/privacy", "/plans"]) {
  test(`links and buttons on ${path} have a 24 px hit area and no text under 12 px`, async ({ stubbed: page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await undersized(page.locator("body"), 24, "[data-course-card]")).toEqual([]);
    expect(await smallText(page.locator("main"), 12)).toEqual([]);
  });
}
