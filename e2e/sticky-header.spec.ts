import { termRange } from "../src/domain/terms";
import { COURSES, expect, freshTerms, openSeeded, PROGRAM, PROGRAM_FIXTURE, seededPlan, semester, test } from "./fixtures";

/**
 * Sticky plan header and collapsible rail programs (Hadi's Claude, 2026-12-14).
 * The schedule scrolls inside <main>, below the 56px TopBar; the header must stay pinned right under the bar.
 */
const [fall] = freshTerms();
const TOP_BAR = 56;

test("the plan header stays pinned under the top bar while the schedule scrolls (1280x800)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const header = page.locator("[data-plan-header]");
  const main = page.locator("main");
  const subline = page.getByText(/\d+ courses?/).first();
  await expect(subline).toBeVisible();
  const before = (await header.boundingBox())!;
  expect(before.y).toBeGreaterThanOrEqual(TOP_BAR - 1);

  await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(200);
  await expect(header).toHaveAttribute("data-stuck", "true");
  const after = (await header.boundingBox())!;
  expect(Math.abs(after.y - TOP_BAR)).toBeLessThanOrEqual(1);
  // Condensed: shorter than at the top, with the actions and chip row still reachable.
  expect(after.height).toBeLessThan(before.height);
  await expect(page.getByRole("button", { name: "Autofill my plan" })).toBeInViewport();
  await expect(page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: "View" })).toBeInViewport();
  // The View menu opens above the header and the cards, not clipped by it.
  await page.getByRole("group", { name: "Plan status" }).getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // Back at the top it expands again, at the same place as before.
  await main.evaluate((el) => el.scrollTo(0, 0));
  await expect(header).not.toHaveAttribute("data-stuck", "true");
  expect((await header.boundingBox())!.height).toBeCloseTo(before.height, 0);
});

test("focusing a card far down the page leaves it clear of the sticky header", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const header = page.locator("[data-plan-header]");
  await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.getByRole("button", { name: "Add year" }).focus();
  await page.getByRole("button", { name: /^CSCI 1933, / }).focus();
  const h = (await header.boundingBox())!;
  const card = (await page.getByRole("button", { name: /^CSCI 1933, / }).boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(h.y + h.height - 1);
});

test("phone: only a compact title row sticks, with the actions in reach (375x700)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const header = page.locator("[data-plan-header]");
  const full = (await header.boundingBox())!;
  await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(header).toHaveAttribute("data-stuck", "true");
  const box = (await header.boundingBox())!;
  expect(Math.abs(box.y - TOP_BAR)).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThan(full.height);
  expect(box.height).toBeLessThan(110);
  await expect(page.getByRole("textbox", { name: "Plan title" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Autofill my plan" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "More plan actions" })).toBeInViewport();
  // The chip row scrolls away on phones.
  await expect(page.getByRole("group", { name: "Plan status" })).not.toBeInViewport();
});

test("a program in the requirements rail collapses, keeps its progress, and stays collapsed after a reload", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const rail = page.getByRole("complementary");
  const toggle = rail.getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const body = page.locator(`#program-${PROGRAM.id}-requirements`);
  await expect(toggle).toHaveAttribute("aria-controls", `program-${PROGRAM.id}-requirements`);
  await expect(body).toBeVisible();
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(24);

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(body).toBeHidden();
  // The count stays visible beside the heading.
  await expect(rail.getByRole("heading", { name: PROGRAM_FIXTURE.name }).locator("xpath=..").getByText(/^\d+\/\d+$/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("complementary").getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(`#program-${PROGRAM.id}-requirements`)).toBeHidden();

  await page.getByRole("complementary").getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true }).click();
  await expect(page.locator(`#program-${PROGRAM.id}-requirements`)).toBeVisible();
});

test("condensing and expanding the header never moves the schedule: small scroll steps across the threshold (1280x800)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const terms = freshTerms();
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const main = page.locator("main");
  const header = page.locator("[data-plan-header]");
  const target = semester(page, terms[3]);
  const top = async () => (await target.boundingBox())!.y;
  const scrollBy = (dy: number) =>
    main.evaluate(async (el, dy) => {
      el.scrollBy(0, dy);
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      return el.scrollTop;
    }, dy);
  const full = (await header.boundingBox())!.height;

  const STEP = 6;
  // A slow wheel: down 25 steps (across the condense threshold at 140), then back up to the top (across the expand threshold at 8).
  const steps = [...Array.from({ length: 40 }, () => STEP), ...Array.from({ length: 70 }, () => -STEP)];
  let prevTop = await top();
  let sawStuck = false;
  let sawExpand = false;
  for (const dy of steps) {
    const before = await main.evaluate((el) => el.scrollTop);
    if (dy < 0 && before === 0) break;
    const was = await header.getAttribute("data-stuck");
    await scrollBy(dy);
    const t = await top();
    // The semester moves by exactly the wheel step: the header flipping adds nothing visible.
    expect(Math.abs(prevTop - t - dy), `step ${dy} from scrollTop ${before}`).toBeLessThanOrEqual(2);
    const now = await header.getAttribute("data-stuck");
    if (was === null && now !== null) sawStuck = true;
    if (was !== null && now === null) sawExpand = true;
    prevTop = t;
  }
  expect(sawStuck && sawExpand, "the header condensed and expanded during the walk").toBe(true);
  // Back at the very top: scrollTop 0 and the full header.
  await main.evaluate((el) => el.scrollTo(0, 0));
  await expect(header).not.toHaveAttribute("data-stuck", "true");
  expect((await header.boundingBox())!.height).toBeCloseTo(full, 0);
  expect(await main.evaluate((el) => el.scrollTop)).toBe(0);
});

test("phone: the requirements count and View stay reachable from More once the chip row has scrolled away (375x700)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  await page.locator("main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const status = page.getByRole("group", { name: "Plan status" });
  await expect(status).not.toBeInViewport();
  await page.getByRole("button", { name: "More plan actions" }).click();
  await page.getByRole("menuitem", { name: /requirements met/ }).waitFor();
  await page.getByRole("menuitem", { name: "View options" }).click();
  await expect(status.getByRole("button", { name: "View" })).toBeInViewport();
  await expect(status.getByRole("button", { name: "View" })).toBeFocused();
});

/** A 5-year plan with ~40 courses (the same three course ids repeated), so the schedule is far taller than the viewport. */
function longPlan() {
  const plan = seededPlan({});
  const extra = termRange(plan.semesters[0].index, 5).map((index) => ({ index, courses: [] as { id: number; lock: "unlocked" }[] }));
  const ids = [COURSES.csci1933.id, COURSES.csci2011.id, COURSES.csci2041.id];
  let n = 0;
  for (const s of extra) for (let i = 0; i < 4 && n < 40; i++, n++) s.courses.push({ id: ids[n % 3], lock: "unlocked" });
  plan.semesters = extra;
  return plan;
}

for (const item of [/requirements met/, "View options"] as const) {
  test(`phone: More -> ${item} from the bottom of a long plan leaves the target clear of the header (375x812)`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openSeeded(page, longPlan());
    const main = page.locator("main");
    const header = page.locator("[data-plan-header]");
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(1500);
    // A programmatic scroll to the very bottom must land there: nothing cancels it.
    expect(await main.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
    const status = page.getByRole("group", { name: "Plan status" });
    await expect(status).not.toBeInViewport();
    await page.getByRole("button", { name: "More plan actions" }).click();
    await page.getByRole("menuitem", { name: item }).click();
    await expect(status.getByRole("button", { name: "View" })).toBeInViewport();
    // Let any header state change settle, then measure.
    await page.waitForTimeout(300);
    const bottom = (await header.boundingBox())!;
    const below = bottom.y + bottom.height;
    const controls = item === "View options" ? [status.getByRole("button", { name: "View" })] : [status.getByRole("button").first(), status.getByRole("button", { name: "View" })];
    for (const c of controls) {
      const box = (await c.boundingBox())!;
      expect(box.y, "control top is below the header's bottom edge").toBeGreaterThanOrEqual(below - 1);
      await expect(c).toBeInViewport({ ratio: 1 });
    }
    await expect(item === "View options" ? status.getByRole("button", { name: "View" }) : status.getByRole("button").first()).toBeFocused();
  });
}

test("programmatic and smooth scrolls reach their targets (375x812)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openSeeded(page, longPlan());
  const main = page.locator("main");
  await main.evaluate((el) => el.scrollTo({ top: 600, behavior: "smooth" }));
  await expect.poll(() => main.evaluate((el) => Math.round(el.scrollTop))).toBe(600);
  await main.evaluate((el) => el.scrollTo(0, 0));
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(0);
});

test("a collapsed program reports itself expanded while a rail filter is showing it, and the toggle is inert then", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const rail = page.getByRole("complementary");
  const toggle = rail.getByRole("button", { name: PROGRAM_FIXTURE.name, exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await rail.getByRole("textbox", { name: "Filter requirements" }).fill("CSCI");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveAttribute("aria-disabled", "true");
  await toggle.click({ force: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await rail.getByRole("textbox", { name: "Filter requirements" }).fill("");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
