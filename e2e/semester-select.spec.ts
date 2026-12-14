import { currentTerm } from "../src/domain/health";
import { nextTerm, previousTerm } from "../src/domain/terms";
import { card, COURSES, expect, label, openSeeded, seededPlan, semester, test } from "./fixtures";

/**
 * Whole-box semester select and term-based lock wording (Hadi's Claude, 2026-12-14). Hadi: "right now only
 * clicking on the title of a semester selects it, change that so its the whole box" and "courses in the
 * spring 2027 semester are marked as 'taken'".
 */
const course = COURSES.csci2041;
const other = COURSES.csci2011;

const selectedName = (term: string) => `${label(term)}, selected: + and Enter add courses here`;

test("clicking empty space in a semester box selects it; cards, the options menu and buttons do not", async ({ stubbed: page }) => {
  const now = currentTerm(new Date());
  const empty = nextTerm(now);
  const plan = seededPlan({});
  plan.semesters = [{ index: now, courses: [{ id: course.id, lock: "unlocked" }] }, { index: empty, courses: [] }];
  await openSeeded(page, plan);
  const box = semester(page, now);
  const picked = (term: string) => page.getByRole("button", { name: selectedName(term) });

  // A card opens its preview and does not select.
  await card(page, now, course).click();
  await expect(page.getByRole("dialog", { name: `${course.code} preview` })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picked(now)).toHaveCount(0);

  // The options menu opens, and choosing an item doesn't select either.
  await box.getByRole("button", { name: `${label(now)} options` }).click();
  await page.getByRole("menuitem", { name: /Add placeholder/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picked(now)).toHaveCount(0);

  // Add placeholder / Register buttons keep their own behaviour.
  await box.getByRole("button", { name: `Register for ${label(now)}` }).click();
  await expect(page.getByRole("dialog", { name: `Register for ${label(now)}` })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picked(now)).toHaveCount(0);

  // Empty space inside the box (header gap, then the empty drop area) selects it.
  const rect = (await box.boundingBox())!;
  await page.mouse.click(rect.x + rect.width - 6, rect.y + rect.height - 6);
  await expect(picked(now)).toBeVisible();
  const emptyBox = semester(page, empty);
  await emptyBox.getByText("Drop courses here").click({ position: { x: 8, y: 6 } }); // the li also holds a button; aim away from it
  await expect(picked(empty)).toBeVisible();
  await expect(picked(now)).toHaveCount(0);
});

test("a semester box shows a pointer and a hover tint", async ({ stubbed: page }) => {
  const plan = seededPlan({});
  await openSeeded(page, plan);
  const box = semester(page, plan.semesters[0].index);
  await expect(box).toHaveCSS("cursor", "pointer");
  const look = () => box.evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).borderTopColor);
  const before = await look();
  const rect = (await box.boundingBox())!;
  await page.mouse.move(rect.x + rect.width - 6, rect.y + rect.height - 6);
  await expect.poll(look).not.toBe(before);
});

test("lock wording follows the semester: taken in the past, in progress now, registered later", async ({ stubbed: page }) => {
  const now = currentTerm(new Date());
  const past = previousTerm(now);
  const future = nextTerm(now);
  // One course per term, so each preview reports a single term.
  const plan = seededPlan({});
  plan.semesters = [
    { index: past, courses: [{ id: course.id, lock: "unlocked" }] },
    { index: now, courses: [{ id: COURSES.csci1933.id, lock: "unlocked" }] },
    { index: future, courses: [{ id: other.id, lock: "locked" }] },
  ];
  await openSeeded(page, plan);

  // No preview left open: a lingering quick look would cover the next card.
  const settle = async () => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".fixed.inset-0.z-50 > *")).toHaveCount(0);
  };
  const lockIn = async (term: string, c: (typeof COURSES)[keyof typeof COURSES], word: string) => {
    await card(page, term, c).click();
    const dialog = page.getByRole("dialog", { name: `${c.code} preview` });
    const lock = dialog.getByRole("button", { name: `Lock as ${word}` });
    await lock.click();
    await expect(dialog.getByRole("button", { name: `Locked (${word})` })).toHaveAttribute("aria-pressed", "true");
    await dialog.getByRole("button", { name: "Close preview" }).click();
    await settle();
  };
  await card(page, now, COURSES.csci1933).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Lock as in progress" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.move(0, 0);
  await card(page, past, course).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Lock as taken" })).toBeVisible();
  await page.keyboard.press("Escape");
  await lockIn(past, course, "taken");
  await lockIn(now, COURSES.csci1933, "in progress");

  // The already-locked future course reads "registered", in the preview and in the registration checklist.
  // A locked card is aria-disabled (it can't be dragged), so open it from its details button.
  await semester(page, future).getByRole("button", { name: `Course details for ${other.code}` }).click();
  const dialog = page.getByRole("dialog", { name: `${other.code} preview` });
  await expect(dialog.getByRole("button", { name: "Locked (registered)" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await settle();
  await semester(page, future).getByRole("button", { name: `Register for ${label(future)}` }).click();
  await expect(page.getByRole("dialog", { name: `Register for ${label(future)}` }).getByText("Marked as registered")).toBeVisible();
  await page.keyboard.press("Escape");
  await settle();

  // A locked card is operable (not aria-disabled) and says so to screen readers, with the term's wording.
  const locked = card(page, future, other);
  await expect(locked).not.toHaveAttribute("aria-disabled", "true");
  await expect(locked).toHaveAccessibleName(/, locked \(registered\)$/);
  // Keyboard first (the context-menu key): Unlock, then the menu offers the term's lock wording.
  const openMenu = async () => {
    await page.mouse.move(0, 0);
    await locked.focus();
    await page.keyboard.press("Shift+F10");
  };
  await openMenu();
  await page.getByRole("menuitem", { name: "Unlock" }).click();
  await expect(locked).not.toHaveAccessibleName(/locked/);
  await openMenu();
  await expect(page.getByRole("menuitem", { name: "Lock as registered" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Lock again from the keyboard: the card reads as locked, and the menu offers Unlock.
  await openMenu();
  await page.getByRole("menuitem", { name: "Lock as registered" }).click();
  await expect(locked).toHaveAccessibleName(/, locked \(registered\)$/);
  await openMenu();
  await expect(page.getByRole("menuitem", { name: "Unlock" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("selecting text inside a semester box does not select the semester", async ({ stubbed: page }) => {
  const now = currentTerm(new Date());
  const plan = seededPlan({});
  plan.semesters = [{ index: now, courses: [] }];
  await openSeeded(page, plan);
  const box = semester(page, now);
  // Drag across the empty-state text, as a student selecting it would; the mouseup ends in a click.
  const r = await box.getByText("Drop courses here").evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.firstChild ?? el);
    const b = range.getBoundingClientRect();
    return { x: b.x, y: b.y + b.height / 2, w: b.width };
  });
  await page.mouse.move(r.x - 1, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w + 1, r.y, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBeTruthy();
  await expect(page.getByRole("button", { name: selectedName(now) })).toHaveCount(0);
});

test("dragging a card within a semester does not select it", async ({ stubbed: page }) => {
  const now = currentTerm(new Date());
  const plan = seededPlan({});
  plan.semesters = [{ index: now, courses: [{ id: course.id, lock: "unlocked" }, { id: other.id, lock: "unlocked" }] }];
  await openSeeded(page, plan);
  const from = (await card(page, now, course).boundingBox())!;
  const to = (await card(page, now, other).boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 24, from.y + from.height / 2 + 10, { steps: 4 });
  await page.mouse.move(to.x + 20, to.y + to.height - 4, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(page.getByRole("button", { name: selectedName(now) })).toHaveCount(0);
});

test("a locked card can be unlocked from the right-click menu, and offers the term's lock wording again", async ({ stubbed: page }) => {
  const future = nextTerm(currentTerm(new Date()));
  const plan = seededPlan({});
  plan.semesters = [{ index: future, courses: [{ id: other.id, lock: "locked" }] }];
  await openSeeded(page, plan);
  const locked = card(page, future, other);
  // dnd-kit's aria-disabled is overridden: a locked card is operable (preview, menu), so it must not read as unavailable.
  await expect(locked).not.toHaveAttribute("aria-disabled", "true");
  await expect(locked).toHaveAccessibleName(/, locked \(registered\)$/);
  await locked.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unlock" }).click();
  await expect(locked).not.toHaveAccessibleName(/locked/);
  await locked.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Lock as registered" })).toBeVisible();
});
