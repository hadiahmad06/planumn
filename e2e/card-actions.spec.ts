import { lockPhase, lockWording } from "../src/domain/lockWording";
import { card, COURSES, expect, freshTerms, label, openSeeded, seededPlan, semester, test } from "./fixtures";

/**
 * Visible course and semester actions (card-ui batch, Hadi's Claude, 2026-12-10): course details have an
 * always-visible button, and Register / Add placeholder are buttons in the semester, not only menu items.
 */
const [fall, spring] = freshTerms();
const course = COURSES.csci2041;
// Fall of this calendar year is the current term from September, a future one before that: the wording follows.
const words = lockWording(lockPhase(fall, new Date()));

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

test("the preview links to GopherGrades instead of listing instructors, and Lock / catalog are buttons", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await card(page, fall, course).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  await expect(dialog.getByText("Grades by instructor")).toHaveCount(0);
  await expect(dialog.getByText("Terms recorded")).toHaveCount(0);
  const grades = dialog.getByRole("link", { name: `${course.code} on Gopher Grades (opens in a new tab)` });
  await expect(grades).toHaveAttribute("href", `https://umn.lol/class/${course.code.replace(/\s+/g, "")}`);
  await expect(grades).toHaveAttribute("target", "_blank");
  await expect(grades).toHaveAttribute("rel", /noopener/);
  await expect(dialog.getByText(/Grade data runs through/)).toBeVisible();
  const lock = dialog.getByRole("button", { name: words.lock });
  expect((await lock.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  await lock.click();
  await expect(dialog.getByRole("button", { name: words.locked })).toHaveAttribute("aria-pressed", "true");
  const catalog = dialog.getByRole("link", { name: `${course.code} in the UMN Catalog (opens in a new tab)` });
  if (await catalog.count()) {
    await expect(catalog).toHaveAttribute("target", "_blank");
    await expect(catalog).toHaveAttribute("rel", /noopener/);
  }
});

test("the description sits below every button, so hovering it never moves them", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await card(page, fall, course).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  const grades = dialog.getByRole("link", { name: `${course.code} on Gopher Grades (opens in a new tab)` });
  const lock = dialog.getByRole("button", { name: words.lock });
  const toggle = dialog.getByRole("button", { name: /^Description/ });
  const before = [(await grades.boundingBox())!.y, (await lock.boundingBox())!.y];
  expect((await toggle.boundingBox())!.y).toBeGreaterThan(before[0]);
  await toggle.hover();
  const region = dialog.locator(`#${await toggle.getAttribute("aria-controls")}`);
  await expect.poll(async () => (await region.boundingBox())?.height ?? 0).toBeGreaterThan(10);
  expect([(await grades.boundingBox())!.y, (await lock.boundingBox())!.y]).toEqual(before);
  // The opened text is really on screen, not clipped inside the panel's scroll area.
  await page.waitForTimeout(400);
  const vh = page.viewportSize()!.height;
  const text = (await region.boundingBox())!;
  const panel = (await dialog.boundingBox())!;
  expect(text.y + text.height).toBeLessThanOrEqual(Math.min(vh, panel.y + panel.height) + 1);
});

test("a preview opened in a bottom corner still has room to open its description", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openSeeded(page, seededPlan({ [fall]: [course.id] }));
  await card(page, fall, course).click();
  const dialog = page.getByRole("dialog", { name: `${course.code} preview` });
  const toggle = dialog.getByRole("button", { name: /^Description/ });
  await toggle.click();
  const region = dialog.locator(`#${await toggle.getAttribute("aria-controls")}`);
  await page.waitForTimeout(400);
  const text = (await region.boundingBox())!;
  const panel = (await dialog.boundingBox())!;
  expect(text.height).toBeGreaterThan(10);
  expect(text.y + text.height).toBeLessThanOrEqual(Math.min(720, panel.y + panel.height) + 1);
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
  // Hovering shows the quick look; only a pinned preview has the GopherGrades link.
  await page.waitForTimeout(600);
  await expect(page.getByRole("link", { name: /on Gopher Grades/ })).toHaveCount(0);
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
