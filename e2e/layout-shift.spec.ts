import type { Locator, Page } from "@playwright/test";
import type { Program } from "../src/domain/requirements";
import { COURSES, expect, freshTerms, openSeeded, PROGRAM, PROGRAM_FIXTURE, seededPlan, test } from "./fixtures";

/**
 * Layout stability of the plan editor with a program loaded (#214, Hadi's Claude, 2026-12-10).
 *
 * The program's requirements and the Lib Ed lookups arrive after first paint. Both responses are held by a
 * gate the test opens itself, so the "slow network" case is the same on every run: the test checks the
 * reserved space is on screen, releases the responses, waits for the real content, then reads the
 * layout-shift entries. No sleeps, so no timing flake.
 */

const [fall] = freshTerms();

const rule = (id: string, courses: (typeof COURSES)[keyof typeof COURSES][]) => ({
  id,
  kind: "courses" as const,
  name: "Take all of these courses",
  notes: null,
  choices: courses.map((c) => ({
    options: [{ groupId: `e2e-${c.id}`, courseId: c.id, code: c.code, title: c.title, credits: { min: 4, max: 4 }, rows: [{ courseId: c.id, code: c.code, title: c.title, credits: { min: 4, max: 4 } }] }],
  })),
  minCourses: courses.length,
  minCredits: 0,
});

/** A major with `rows` requirements. The stub program has one, too few to shift anything; CS B.S. has about five. */
const programWith = (rows: number): Program => ({
  ...PROGRAM_FIXTURE,
  requirements: Array.from({ length: rows }, (_, i) => ({
    id: `e2e-req-${i}`,
    name: `Requirement area ${i + 1}`,
    notes: null,
    rules: [rule(`e2e-req-${i}-rule`, [COURSES.csci1933, COURSES.csci2011, COURSES.csci2041])],
  })),
});

/** Collect layout shifts (without recent input) from the first frame on. */
async function trackShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number; __shifts: { value: number; at: number; nodes: string[] }[] };
    w.__cls = 0;
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; startTime: number; sources: { node: Element | null }[] }[])
        if (!e.hadRecentInput) {
          w.__cls += e.value;
          // What moved, for the failure message: tag, aria-label or first words of text.
          const nodes = e.sources.map((s) => {
            const el = s.node as Element | null;
            return el ? `${el.tagName.toLowerCase()}[${el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().slice(0, 30)}]` : "?";
          });
          w.__shifts.push({ value: Number(e.value.toFixed(4)), at: Math.round(e.startTime), nodes });
        }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

async function readShifts(page: Page) {
  // Two frames, so shifts from the last render are reported before reading.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(() => {
    const w = window as unknown as { __cls: number; __shifts: { value: number; at: number; nodes: string[] }[] };
    return { cls: w.__cls, shifts: w.__shifts };
  });
}

const WIDTHS = [
  { width: 1024, height: 768 },
  { width: 1280, height: 900 },
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
];

/**
 * Open the seeded plan with the program and Lib Ed responses held, run `whileLoading` (the reserved space is
 * on screen), release them and wait for the real content. Returns the rail.
 */
async function openWithSlowNetwork(page: Page, rows: number, whileLoading?: (rail: Locator) => Promise<void>) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/programs/*", async (route) => {
    await gate;
    await route.fulfill({ json: programWith(rows) });
  });
  await page.route("**/api/libed?*", async (route) => {
    await gate;
    const ids = (new URL(route.request().url()).searchParams.get("ids") ?? "").split(",").filter(Boolean);
    await route.fulfill({ json: Object.fromEntries(ids.map((id) => [id, []])) });
  });
  const narrow = (page.viewportSize()?.width ?? 1024) < 768;
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci1933.id] }));
  const rail = narrow ? page.locator("main") : page.getByRole("complementary");
  if (narrow) await page.getByRole("button", { name: /^Requirements/ }).click();
  await expect(rail.getByRole("heading", { name: "Liberal Education (Twin Cities)" })).toBeVisible();
  await whileLoading?.(rail);
  release();
  await expect(rail.getByRole("button", { name: `Requirement area ${rows}` })).toBeVisible();
  await expect(rail.getByRole("region", { name: "Double-dip finder" }).getByText(/\d+ found$/)).toBeVisible();
  return rail;
}

for (const size of WIDTHS) {
  test(`layout shift: the editor with a program loaded stays under 0.1 CLS at ${size.width}x${size.height}`, async ({ stubbed: page }) => {
    await page.setViewportSize(size);
    await trackShifts(page);
    await openWithSlowNetwork(page, 5, async (rail) => {
      // While loading: a polite status for assistive tech; the placeholder rows are hidden from it.
      await expect(rail.getByRole("status").filter({ hasText: "Loading requirements" })).toBeAttached();
      await expect(rail.locator("[aria-busy=true]").first()).toBeAttached();
    });
    const { cls, shifts } = await readShifts(page);
    console.log(`CLS ${size.width}x${size.height}: ${cls.toFixed(3)} ${JSON.stringify(shifts)}`);
    expect(cls, `layout shifts ${JSON.stringify(shifts)}`).toBeLessThan(0.1);
  });
}

test("layout shift: a program that was loaded before reserves exactly its own height next time (768x1024, 9 requirements)", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await trackShifts(page);
  await openWithSlowNetwork(page, 9); // first visit: the skeleton guesses the size
  await page.unroute("**/api/programs/*");
  await page.unroute("**/api/libed?*");
  // Hold the program again, before the reload, so the fetch can't start unrouted.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/programs/*", async (route) => {
    await gate;
    await route.fulfill({ json: programWith(9) });
  });
  await page.reload(); // the rail remembers 9 rows now
  const rail = page.getByRole("complementary");
  await expect(rail.getByRole("heading", { name: "Liberal Education (Twin Cities)" })).toBeVisible();
  await expect(rail.getByRole("status").filter({ hasText: "Loading requirements" })).toBeAttached();
  release();
  await expect(rail.getByRole("button", { name: "Requirement area 9" })).toBeVisible();
  await expect(rail.getByRole("region", { name: "Double-dip finder" }).getByText(/\d+ found$/)).toBeVisible();
  const { cls, shifts } = await readShifts(page);
  console.log(`CLS repeat visit 768x1024: ${cls.toFixed(3)} ${JSON.stringify(shifts)}`);
  expect(cls, `layout shifts ${JSON.stringify(shifts)}`).toBeLessThan(0.1);
});

test("layout shift: the loading placeholders don't animate when the user prefers reduced motion", async ({ stubbed: page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(WIDTHS[0]);
  await openWithSlowNetwork(page, 5, async (rail) => {
    const bar = rail.locator("ul[aria-hidden] li").first().locator("span.rounded-full").first();
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  });
});
