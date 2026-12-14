import { COURSES, expect, freshTerms, openSeeded, PROGRAM, seededPlan, test } from "./fixtures";
import { hitSize } from "./hitArea";
import type { Page } from "@playwright/test";

/**
 * UI audit #267 / #271 (Hadi's Claude, 2026-12-14): the requirements rail's tools start collapsed and stay as the
 * student left them, small rail controls have a 24px hit area (44px on touch; see mobile.spec.ts), and a program that
 * isn't in the catalog names itself and offers no Retry.
 */
const [fall] = freshTerms();
export const TOOLS = ["Double-dip finder", "Liberal Education coverage", "Prerequisite chain", "Minor finder"] as const;

const toggleOf = (page: Page, tool: (typeof TOOLS)[number]) =>
  page.getByRole("region", { name: tool }).getByRole("button", { name: new RegExp(`^${tool === "Liberal Education coverage" ? "Liberal Education" : tool}`) });

test("rail tools start collapsed and remember being opened across a reload (#271 Q1)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  for (const tool of TOOLS) await expect(toggleOf(page, tool)).toHaveAttribute("aria-expanded", "false");
  // Collapsed, each still says something useful on its header line.
  await expect(page.getByRole("region", { name: "Double-dip finder" })).toContainText(/\d+ found/);
  await expect(page.getByRole("region", { name: "Liberal Education coverage" })).toContainText(/\d+\/\d+ in plan/);
  // The rail is no longer thousands of pixels of finders: every tool section is one header row.
  const heights = await Promise.all(TOOLS.map((t) => page.getByRole("region", { name: t }).evaluate((e) => e.getBoundingClientRect().height)));
  for (const h of heights) expect(h).toBeLessThan(90);

  await toggleOf(page, "Prerequisite chain").click();
  await toggleOf(page, "Liberal Education coverage").click();
  await expect(toggleOf(page, "Prerequisite chain")).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(toggleOf(page, "Prerequisite chain")).toHaveAttribute("aria-expanded", "true");
  await expect(toggleOf(page, "Liberal Education coverage")).toHaveAttribute("aria-expanded", "true");
  await expect(toggleOf(page, "Double-dip finder")).toHaveAttribute("aria-expanded", "false");
  await expect(toggleOf(page, "Minor finder")).toHaveAttribute("aria-expanded", "false");
  // Closing is remembered too.
  await toggleOf(page, "Prerequisite chain").click();
  await page.reload();
  await expect(toggleOf(page, "Prerequisite chain")).toHaveAttribute("aria-expanded", "false");
  await expect(toggleOf(page, "Liberal Education coverage")).toHaveAttribute("aria-expanded", "true");
});

test("the Tools strip still opens a collapsed finder (#271 Q1)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  await expect(toggleOf(page, "Double-dip finder")).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("group", { name: "Planning tools" }).getByRole("button", { name: /^Double-dips/ }).click();
  await expect(toggleOf(page, "Double-dip finder")).toHaveAttribute("aria-expanded", "true");
  await expect(toggleOf(page, "Double-dip finder")).toBeFocused();
});

test("small rail controls take a 24px click (#267 R3, #271 Q2)", async ({ stubbed: page }) => {
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const rail = page.getByRole("complementary");
  const controls = [
    rail.getByRole("checkbox", { name: "Hide completed requirements" }),
    rail.getByRole("button", { name: `Remove ${PROGRAM.name}` }),
    rail.getByRole("button", { name: new RegExp(`^${PROGRAM.name}`) }),
    ...TOOLS.map((t) => toggleOf(page, t)),
  ];
  for (const c of controls) {
    const { w, h, coarse } = await hitSize(c);
    const min = coarse ? 44 : 24;
    expect(Math.min(w, h), `${await c.evaluate((e) => e.getAttribute("aria-label") ?? (e.textContent?.slice(0, 30) || e.outerHTML.slice(0, 60)))}: ${w}x${h}`).toBeGreaterThanOrEqual(min);
  }
});

test("Retry on a server error has a 24px click target (#267 R3, R4)", async ({ stubbed: page }) => {
  await page.route("**/api/programs/*", (route) => route.fulfill({ status: 503, json: { error: "Couldn't load this program. Try again." } }));
  await openSeeded(page, seededPlan({ [fall]: [COURSES.csci2041.id] }));
  const rail = page.getByRole("complementary");
  const retry = rail.getByRole("button", { name: "Retry" }).first();
  await expect(retry).toBeVisible();
  const { w, h } = await hitSize(retry);
  expect(Math.min(w, h)).toBeGreaterThanOrEqual(24);
});

test("an unmatched program names itself and has no Retry (#267 R4)", async ({ stubbed: page }) => {
  const plan = seededPlan({ [fall]: [COURSES.csci2041.id] });
  plan.programs = ["0520MING07"]; // Mathematics Minor: the stub answers 404 for any id but the fixture program
  await openSeeded(page, plan);
  const rail = page.getByRole("complementary");
  await expect(rail.getByText(/isn't in this catalog year/)).toBeVisible();
  await expect(rail.getByText(/Mathematics Minor isn't in this catalog year/)).toBeVisible();
  await expect(rail.getByText("Program not found")).toHaveCount(0);
  await expect(rail.getByRole("button", { name: "Retry" })).toHaveCount(0);

  // A program id the options list doesn't know falls back to the id.
  const unknown = seededPlan({ [fall]: [COURSES.csci2041.id] }, "Unknown program plan");
  unknown.programs = ["ZZZ999"];
  await openSeeded(page, unknown, "local-e2e-seed-unknown");
  await expect(rail.getByText(/Program ZZZ999 isn't in this catalog year/)).toBeVisible();
});
