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
  // Description (and prerequisites) come before the instructor list, which is capped until "Show all".
  const descriptionFirst = await dialog.evaluate((el) => {
    const find = (re: RegExp, tag: string) => [...el.querySelectorAll(tag)].find((n) => re.test(n.textContent ?? ""));
    const description = find(/^Description/, "button");
    const grades = find(/^Grades by instructor$/, "h4");
    return !!description && !!grades && !!(description.compareDocumentPosition(grades) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(descriptionFirst).toBe(true);
  const showAll = dialog.getByRole("button", { name: /^Show all \d+ instructors$/ });
  await expect(showAll).toBeVisible();
  const n = Number(/\d+/.exec((await showAll.textContent())!)![0]);
  await expect(dialog.locator("details", { has: page.locator("summary") }).filter({ hasText: "recorded grades" })).toHaveCount(3);
  await showAll.click();
  await expect(dialog.locator("details").filter({ hasText: "recorded grades" })).toHaveCount(n);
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

test.describe("narrow cards (768px, three columns)", () => {
  test.use({ viewport: { width: 768, height: 900 } });
  test("credits stay visible, the (i) button steps aside, and the semester menu keeps a 24px target", async ({ stubbed: page }) => {
    await openSeeded(page, seededPlan({ [fall]: [course.id] }));
    const c = card(page, fall, course);
    await expect(c).toContainText("4 cr");
    await expect(c.getByText("4 cr").locator("visible=true").first()).toBeVisible();
    await expect(semester(page, fall).getByRole("button", { name: `Course details for ${course.code}` })).toBeHidden();
    const kebab = (await semester(page, fall).getByRole("button", { name: /options$/ }).boundingBox())!;
    expect(kebab.width).toBeGreaterThanOrEqual(24);
    await c.click(); // the card itself still opens the details
    await expect(page.getByRole("dialog", { name: `${course.code} preview` })).toBeVisible();
  });
});

test("a press on the (i) button that is dragged away does not open the preview", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const box = (await semester(page, fall).getByRole("button", { name: `Course details for ${course.code}` }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 9, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); // back on the button, but it was a drag
  await page.mouse.up();
  // Hovering shows the quick look; only a pinned preview has the "Grades by instructor" section.
  await page.waitForTimeout(600);
  await expect(page.getByRole("heading", { name: "Grades by instructor" })).toHaveCount(0);
});

const previewDialog = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: `${course.code} preview` });

test("a vertical drag that starts on the (i) button and ends on it does not open the preview", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const info = semester(page, fall).getByRole("button", { name: `Course details for ${course.code}` });
  const box = (await info.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 30, { steps: 5 });
  await page.mouse.move(x, y + 60, { steps: 5 });
  await page.mouse.move(x, y, { steps: 5 }); // released over the button again: still a drag
  await page.mouse.up();
  // Leave the card: the hover quick look closes, so any dialog still there was pinned by a click.
  await page.mouse.move(1, 1);
  await expect(previewDialog(page)).toHaveCount(0);
  // A plain click afterwards works: the drag left no stale state behind.
  await info.click();
  await expect(previewDialog(page)).toBeVisible();
});

test("a press that travels and is released away from the (i) button does not swallow the next keyboard activation", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  const info = semester(page, fall).getByRole("button", { name: `Course details for ${course.code}` });
  const box = (await info.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y + 40, { steps: 5 });
  await page.mouse.up(); // released away from the button
  await expect(previewDialog(page)).toHaveCount(0);
  await info.focus();
  await page.keyboard.press("Enter");
  await expect(previewDialog(page)).toBeVisible();
});
