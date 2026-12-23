import { addPriorCredit, addYearAtStart } from "../src/domain/planOps";
import { currentTerm } from "../src/domain/health";
import { groupByYear } from "../src/domain/planOps";
import { academicYearLabel } from "../src/domain/terms";
import type { Plan } from "../src/domain/plan";
import { card, COURSES, expect, openSeeded, seededPlan, semester, test } from "./fixtures";

/**
 * Prior credit as a grid, and hiding years (Hadi's Claude, 2026-12-14).
 */
const PRIOR = "Prior credit (AP, IB, transfer)";
const prior = (page: import("@playwright/test").Page) => page.getByRole("region", { name: PRIOR, exact: true });

/** A plan with a prior-credit semester: two courses and six placeholders, and one course in the first regular term. */
function priorPlan(): Plan {
  let plan = addPriorCredit(seededPlan({}));
  const first = plan.semesters.find((s) => s.kind !== "prior")!.index;
  plan = {
    ...plan,
    semesters: plan.semesters.map((s) =>
      s.kind === "prior"
        ? {
            ...s,
            courses: [COURSES.csci2011, COURSES.csci1933].map((c) => ({ id: c.id, lock: "unlocked" as const })),
            placeholders: Array.from({ length: 6 }, (_, i) => ({ key: `p${i}`, label: `AP Placeholder ${i + 1}`, credits: 4 })),
          }
        : s.index === first
          ? { ...s, courses: [{ id: COURSES.csci2041.id, lock: "unlocked" as const }] }
          : s,
    ),
  };
  return plan;
}
const firstTerm = (plan: Plan) => plan.semesters.find((s) => s.kind !== "prior")!.index;

const priorCard = (page: import("@playwright/test").Page, course: (typeof COURSES)[keyof typeof COURSES]) =>
  prior(page).getByRole("button", { name: new RegExp(`^${course.code} `) });

test.describe("prior credit grid at 1280", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("items flow in several columns, not one tall column", async ({ stubbed: page }) => {
    await openSeeded(page, priorPlan());
    await expect(prior(page)).toBeVisible();
    await expect(prior(page).getByRole("heading", { name: PRIOR })).toBeVisible();
    await expect(priorCard(page, COURSES.csci2011)).toBeVisible();
    const items = prior(page).locator("ul > li");
    await expect(items).toHaveCount(8);
    const boxes = await items.evaluateAll((els) => els.map((e) => ({ top: Math.round(e.getBoundingClientRect().top), left: Math.round(e.getBoundingClientRect().left) })));
    const columns = new Set(boxes.map((b) => b.left)).size;
    const rows = new Set(boxes.map((b) => b.top)).size;
    expect(columns).toBeGreaterThanOrEqual(3);
    expect(rows).toBeLessThanOrEqual(3);
    // The details button and the course name stay on the compact card.
    await expect(prior(page).getByRole("button", { name: `Course details for ${COURSES.csci2011.code}` })).toBeVisible();
    await prior(page).getByRole("button", { name: `Course details for ${COURSES.csci2011.code}` }).click();
    await expect(page.getByRole("dialog", { name: `${COURSES.csci2011.code} preview` })).toBeVisible();
  });

  test("a course can be dragged from a term into the prior grid and back", async ({ stubbed: page }) => {
    const plan = priorPlan();
    const term = firstTerm(plan);
    await openSeeded(page, plan);
    const source = (await card(page, term, COURSES.csci2041).boundingBox())!;
    const target = (await priorCard(page, COURSES.csci2011).boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + source.width / 2 + 10, source.y + source.height / 2 + 10, { steps: 5 });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 20 });
    await expect(prior(page)).toHaveClass(/bg-accent-soft\/60/);
    await page.mouse.up();
    await expect(priorCard(page, COURSES.csci2041)).toBeVisible();
    await expect(card(page, term, COURSES.csci2041)).toHaveCount(0);

    // And back to the term (drop on its background).
    const back = (await priorCard(page, COURSES.csci2041).boundingBox())!;
    const home = (await semester(page, term).boundingBox())!;
    await page.mouse.move(back.x + back.width / 2, back.y + back.height / 2);
    await page.mouse.down();
    await page.mouse.move(back.x + back.width / 2 + 10, back.y + back.height / 2 + 10, { steps: 5 });
    await page.mouse.move(home.x + home.width / 2, home.y + home.height - 10, { steps: 20 });
    await page.mouse.up();
    await expect(card(page, term, COURSES.csci2041)).toBeVisible();
    await expect(priorCard(page, COURSES.csci2041)).toHaveCount(0);
  });

  test("a course reorders inside the prior grid by dragging", async ({ stubbed: page }) => {
    await openSeeded(page, priorPlan());
    const names = () => prior(page).locator("ul > li button[data-course-card]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!.match(/^\S+ \S+/)![0]));
    expect(await names()).toEqual(["CSCI 2011", "CSCI 1933"]);
    const a = (await priorCard(page, COURSES.csci2011).boundingBox())!;
    const b = (await priorCard(page, COURSES.csci1933).boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 5, { steps: 5 });
    await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 20 });
    await page.mouse.up();
    await expect.poll(names).toEqual(["CSCI 1933", "CSCI 2011"]);
  });

  test("keyboard move (Shift+Space) from a term lands in the prior card, named in announcements", async ({ stubbed: page }) => {
    const plan = priorPlan();
    const term = firstTerm(plan);
    await openSeeded(page, plan);
    await card(page, term, COURSES.csci2041).focus();
    await page.keyboard.press("Shift+Space");
    const live = page.locator("#planumn-announcer");
    await expect(live).toContainText(`${COURSES.csci2041.code} is over`);
    await expect(live).not.toContainText("pc:");
    await page.keyboard.press("Escape");
    await expect(card(page, term, COURSES.csci2041)).toBeVisible();
    // Alt+Arrow and placeholders still work in the grid.
    await expect(prior(page).getByRole("button", { name: "Remove placeholder AP Placeholder 1" })).toBeVisible();
    await prior(page).getByRole("button", { name: "Remove placeholder AP Placeholder 1" }).click();
    await expect(prior(page).locator("ul > li")).toHaveCount(7);
  });
});

test.describe("prior credit grid at 375", () => {
  test.use({ viewport: { width: 375, height: 800 } });
  test("renders as a full-width card without horizontal overflow", async ({ stubbed: page }) => {
    await openSeeded(page, priorPlan());
    await expect(prior(page)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const box = (await prior(page).boundingBox())!;
    expect(box.width).toBeGreaterThan(300);
  });
});

test("the prior card's menu has no Register item, only placeholder and remove", async ({ stubbed: page }) => {
  await openSeeded(page, priorPlan());
  await prior(page).getByRole("button", { name: `${PRIOR} options` }).click();
  await expect(page.getByRole("menuitem", { name: "Add placeholder…" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: `Remove ${PRIOR}` })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Register/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem")).toHaveCount(2);
});

test("no prior semester: the add entry is still offered", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({}));
  await page.getByRole("button", { name: "Add AP, IB or transfer credit" }).click();
  await expect(prior(page)).toBeVisible();
  await expect(prior(page).getByRole("button", { name: "Add placeholder" }).first()).toBeVisible();
});

/** Plan with three extra earlier years before this year's Fall; the first of them is long past. */
function longPlan(): Plan {
  let plan = seededPlan({});
  for (let i = 0; i < 3; i++) plan = addYearAtStart(plan);
  return plan;
}

test.describe("hide years", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("Hide past years hides earlier years, Show restores them, and the choice survives a reload", async ({ stubbed: page }) => {
    const plan = longPlan();
    const years = groupByYear(plan.semesters);
    const past = years.filter((g) => g.semesters.every((s) => s.index < currentTerm(new Date()))).length;
    expect(past).toBeGreaterThanOrEqual(2);
    const oldest = academicYearLabel(years[0].startYear);
    await openSeeded(page, plan);
    await expect(page.getByRole("button", { name: `Collapse ${oldest}` })).toBeVisible();

    await page.getByRole("button", { name: "View" }).click();
    await page.getByRole("checkbox", { name: "Hide past years" }).check();
    await page.keyboard.press("Escape");
    const summary = page.getByText(`${past} earlier years hidden`);
    await expect(summary).toBeVisible();
    await expect(page.getByRole("button", { name: `Collapse ${oldest}` })).toHaveCount(0);

    await page.reload();
    await expect(page.getByText(`${past} earlier years hidden`)).toBeVisible();

    await page.getByRole("button", { name: "Show", exact: true }).click();
    await expect(page.getByText("earlier years hidden")).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Collapse ${oldest}` })).toBeVisible();
    await page.reload();
    await expect(page.getByText("earlier years hidden")).toHaveCount(0);
  });

  test("a year collapses from its labelled chevron, and collapse all / expand all work", async ({ stubbed: page }) => {
    const plan = longPlan();
    const years = groupByYear(plan.semesters);
    const label = academicYearLabel(years[0].startYear);
    await openSeeded(page, plan);
    const toggle = page.getByRole("button", { name: `Collapse ${label}` });
    await expect(toggle).toHaveAttribute("title", `Collapse ${label}`);
    await toggle.click();
    await expect(page.getByRole("button", { name: `Expand ${label}` })).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Collapse all years" }).click();
    await expect(page.getByRole("button", { name: /^Expand \d{4}–\d{2}$/ })).toHaveCount(years.length);
    await page.getByRole("button", { name: "Expand all years" }).click();
    await expect(page.getByRole("button", { name: /^Collapse \d{4}–\d{2}$/ })).toHaveCount(years.length);
  });
});

/** Long codes plus the "Elective" chip squeeze a compact card's first row; the credit label must still show in full (Hadi's Claude, 2026-12-14). */
for (const width of [1280, 768]) {
  test(`prior cards with long codes and the Elective chip keep their credits fully visible at ${width}`, async ({ stubbed: page }) => {
    await page.setViewportSize({ width, height: 900 });
    const ids = [166, 1649, 3656, 1811, COURSES.csci1933.id];
    let plan = addPriorCredit(seededPlan({}));
    plan = { ...plan, semesters: plan.semesters.map((s) => (s.kind === "prior" ? { ...s, courses: ids.map((id) => ({ id, lock: "unlocked" as const })) } : s)) };
    await openSeeded(page, plan);
    const items = prior(page).locator("ul > li");
    await expect(items).toHaveCount(ids.length);
    await expect(prior(page).getByText("Elective").first()).toBeVisible();
    // Cards show "…" until their course data loads; measure only once every code has rendered.
    for (const code of ["CHEM 1061", "MATH 1155", "CHEM 1911W", "MATH 1471", "CSCI 1933"])
      await expect(prior(page).getByText(code, { exact: true }).first()).toBeVisible();
    const results = await items.evaluateAll((els) =>
      els.map((li) => {
        const shown = (sp: Element) => getComputedStyle(sp).visibility !== "hidden" && sp.getClientRects().length > 0;
        const spans = [...li.querySelectorAll("span")].filter(shown);
        const credits = spans.filter((sp) => /^\d+(\.\d+)? cr$/.test(sp.textContent?.trim() ?? ""));
        const code = spans.find((sp) => sp.classList.contains("font-semibold"));
        const chip = spans.find((sp) => sp.textContent?.trim() === "Elective" && sp.classList.contains("truncate"));
        const card = li.getBoundingClientRect();
        const c = credits[0]?.getBoundingClientRect();
        const k = code?.getBoundingClientRect();
        const info = li.querySelector<HTMLElement>('button[aria-label^="Course details"]')?.getBoundingClientRect();
        const hit = c ? document.elementFromPoint(c.left + c.width * 0.75, c.top + c.height / 2) : null;
        return {
          code: code?.textContent?.trim() ?? "",
          count: credits.length,
          text: credits[0]?.textContent?.trim() ?? "",
          width: c?.width ?? 0,
          insideRight: c ? card.right - c.right : -1,
          insideLeft: c ? c.left - card.left : -1,
          gapToCode: c && k ? c.left - k.right : -1,
          gapToInfo: c && info ? info.left - c.right : 99,
          hitDesc: hit ? `${hit.tagName}` : "none",
          hit: Boolean(hit && credits[0] && (hit === credits[0] || credits[0].contains(hit))),
          chipTruncated: chip ? chip.scrollWidth > chip.clientWidth : false,
        };
      }),
    );
    console.log(`prior cards at ${width}:`, results.map((r) => `${r.code} ${r.text} chipTruncated=${r.chipTruncated}`).join(" | "));
    expect(results.map((r) => r.code)).toEqual(["CHEM 1061", "MATH 1155", "CHEM 1911W", "MATH 1471", "CSCI 1933"]);
    for (const r of results) {
      expect(r.count, r.code).toBe(1);
      expect(r.text, r.code).toMatch(/^\d+(\.\d+)? cr$/);
      expect(r.width, r.code).toBeGreaterThan(0);
      expect(r.insideRight, `${r.code} credits right edge inside the card`).toBeGreaterThanOrEqual(-1);
      expect(r.insideLeft, `${r.code} credits left edge inside the card`).toBeGreaterThanOrEqual(0);
      expect(r.gapToCode, `${r.code} credits do not overlap the code`).toBeGreaterThanOrEqual(-0.5);
      expect(r.gapToInfo, `${r.code} credits do not overlap the details button`).toBeGreaterThanOrEqual(-0.5);
      expect(r.hit, `${r.code} credits are not clipped by an ancestor (hit ${r.hitDesc})`).toBe(true);
    }
    // The row really is squeezed: at least one Elective chip had to give way.
    expect(results.some((r) => r.chipTruncated)).toBe(true);
  });
}
