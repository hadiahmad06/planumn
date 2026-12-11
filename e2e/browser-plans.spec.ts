import fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, stubBackends, test } from "./fixtures";

/**
 * PR 2 of docs/agent/local-plans-design.md (Hadi's Claude, 2026-12-11): My Plans signed out and the cues for
 * plans that are only saved in the browser (chip, toast, banner), plus plan files.
 */

const LOCAL_URL = /\/plan\/local\/[0-9a-f-]{36}$/;
const TITLE = (page: Page) => page.getByRole("textbox", { name: "Plan title" });
const toast = (page: Page) => page.getByTestId("browser-plan-toast");
const banner = (page: Page) => page.getByTestId("browser-plan-banner");

async function startPlan(page: Page, title?: string) {
  await page.goto("/plan/new");
  await expect(page).toHaveURL(LOCAL_URL);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  if (title) {
    await TITLE(page).fill(title);
    await TITLE(page).press("Enter");
    await expect(page.getByRole("status").filter({ hasText: /^Saved in your browser/ })).toBeVisible();
  }
  return page.url();
}
const headingFocused = (page: Page) =>
  page.evaluate(() => document.activeElement?.tagName === "H1" && document.activeElement.closest("main") !== null);

test("My Plans signed out lists browser plans: rename, duplicate, recycle bin, recover", async ({ stubbed: page }) => {
  await startPlan(page, "Alpha plan");
  await startPlan(page, "Beta plan");
  await page.goto("/plans");

  await expect(page.getByRole("heading", { name: "In your browser" })).toBeVisible();
  await expect(page.getByText("Plans here aren't backed up. Download a plan file, or sign in to keep them in your account.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Alpha plan", exact: true })).toHaveAttribute("href", LOCAL_URL);
  await expect(page.getByRole("link", { name: "Beta plan" })).toBeVisible();

  // Rename.
  const row = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
  await row("Alpha plan").getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Plan title" }).fill("Alpha renamed");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("link", { name: "Alpha renamed", exact: true })).toBeVisible();

  // Duplicate: a second plan with its own URL.
  await row("Alpha renamed").getByRole("button", { name: "Duplicate" }).click();
  const copy = page.getByRole("link", { name: "Alpha renamed (copy)", exact: true });
  await expect(copy).toBeVisible();
  expect(await copy.getAttribute("href")).not.toBe(await page.getByRole("link", { name: "Alpha renamed", exact: true }).getAttribute("href"));

  // Recycle bin and recover.
  await row("Beta plan").getByRole("button", { name: "Move to bin" }).click();
  await expect(page.getByRole("link", { name: "Beta plan", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: /Recycle bin \(1\)/ }).click();
  await expect(page.getByRole("heading", { name: "Beta plan" })).toBeVisible();
  await expect(page.getByText(/^Recovery ends/)).toBeVisible();
  await page.getByRole("button", { name: "Recover" }).click();
  await page.getByRole("radio", { name: /Active \(3\)/ }).click();
  await expect(page.getByRole("link", { name: "Beta plan", exact: true })).toBeVisible();

  // Everything survives a reload; nothing is a dialog.
  await page.reload();
  await expect(page.getByRole("link", { name: "Beta plan", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the In your browser chip names the plan's state and its tooltip explains it", async ({ stubbed: page }) => {
  await startPlan(page);
  const chip = page.getByRole("button", { name: /In your browser/ });
  await expect(chip).toBeVisible();
  const tip = page.getByRole("status").filter({ hasText: "Only saved in this browser. Clearing browser data or using another browser or device won't have it. Sign in to back it up." });
  await expect(tip).toHaveCount(0); // nothing pops up by itself
  await chip.hover();
  await expect(tip).toBeVisible();
});

test("the toast shows once for a new plan, pauses on hover, closes with ×, and is not repeated on reload", async ({ stubbed: page }) => {
  await startPlan(page);
  await expect(toast(page)).toContainText("Saved in your browser. Sign in to back it up.");
  await expect(toast(page).getByRole("link", { name: "Sign in" })).toBeVisible();
  const bar = page.getByTestId("browser-plan-toast-bar");
  const state = () => bar.evaluate((el) => ({ paused: getComputedStyle(el).animationPlayState, time: Number(el.getAnimations()[0]?.currentTime ?? -1) }));
  expect((await state()).paused).toBe("running");

  await toast(page).hover();
  await expect.poll(async () => (await state()).paused).toBe("paused");
  await page.waitForTimeout(300); // let the pause take effect before sampling
  const frozen = (await state()).time;
  await page.waitForTimeout(700);
  expect((await state()).time).toBe(frozen);
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await state()).paused).toBe("running");

  await toast(page).getByRole("button", { name: "Close" }).click();
  await expect(toast(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(toast(page)).toHaveCount(0);
});

test("the toast leaves by itself after about six seconds", async ({ stubbed: page }) => {
  await startPlan(page);
  await expect(toast(page)).toBeVisible();
  const started = Date.now();
  await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
  expect(Date.now() - started).toBeGreaterThan(3500);
});

test("with reduced motion the toast bar steps instead of sliding", async ({ stubbed: page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startPlan(page);
  await expect(page.getByTestId("browser-plan-toast-bar")).toHaveCSS("animation-timing-function", /steps\(6/);
});

test("a tap on the toast keeps it open until × is pressed", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 }, baseURL });
  const page = await context.newPage();
  await stubBackends(page, baseURL ?? "http://localhost:3101");
  await startPlan(page);
  await toast(page).tap({ position: { x: 20, y: 10 } });
  await expect(page.getByTestId("browser-plan-toast-bar")).toHaveCSS("animation-play-state", "paused");
  await page.waitForTimeout(7000);
  await expect(toast(page)).toBeVisible();
  await toast(page).getByRole("button", { name: "Close" }).tap();
  await expect(toast(page)).toHaveCount(0);
  await context.close();
});

test("banner ×: hides it for this plan for this visit, and the next plan still shows it", async ({ stubbed: page }) => {
  await startPlan(page);
  await expect(banner(page)).toContainText("This plan is only saved in your browser.");
  await expect(banner(page).getByRole("link", { name: "Sign in to back up" })).toBeVisible();
  await expect(banner(page).getByRole("button", { name: "Download plan file" })).toBeVisible();
  const box = (await banner(page).boundingBox())!;
  expect(box.height).toBeLessThan(48);
  for (const button of await banner(page).getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(24);

  await banner(page).getByRole("button", { name: "Close" }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect.poll(() => headingFocused(page)).toBe(true);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await expect(banner(page)).toHaveCount(0); // same visit
  expect(await page.evaluate(() => localStorage.getItem("planumn:banner-off:v1"))).toBeNull();

  await startPlan(page);
  await expect(banner(page)).toBeVisible(); // another plan
});

test("banner Don't show this again hides it on every plan in this browser", async ({ stubbed: page }) => {
  const first = await startPlan(page);
  await banner(page).getByRole("button", { name: "Don't show this again" }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect.poll(() => headingFocused(page)).toBe(true);
  await startPlan(page);
  await expect(banner(page)).toHaveCount(0);
  await page.goto(first);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  // The chip and save status stay.
  await expect(page.getByRole("button", { name: /In your browser/ })).toBeVisible();
  await expect(page.getByText(/^Saves in your browser|^Saved in your browser/)).toBeVisible();
});

test("the top bar says Sign in to back up once the browser has plans", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  const bar = page.getByRole("navigation", { name: "Account" });
  await expect(bar.getByRole("button", { name: "Sign in to back up", exact: true })).toBeVisible();
});

test("a plan file chosen before My Plans hydrates still opens as a new plan", async ({ stubbed: page }, testInfo) => {
  const file = testInfo.outputPath("early.planumn.json");
  fs.writeFileSync(file, JSON.stringify({ title: "Early file", id: null, user_id: null, programs: [], semesters: [], can_view: [], created_at: "2026-12-01T00:00:00.000Z", last_updated: "2026-12-01T00:00:00.000Z", deletion_scheduled_at: null }));
  // Hold the JS chunks so the file is chosen on the server-rendered page (e2e-worker on #230).
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route((url) => url.pathname.startsWith("/_next/static/") && url.pathname.endsWith(".js"), async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/plans", { waitUntil: "domcontentloaded" });
  const input = page.getByLabel("Plan file");
  if (await input.count()) {
    await input.setInputFiles(file);
    release();
    await expect(page).toHaveURL(LOCAL_URL);
    await expect(TITLE(page)).toHaveValue("Early file");
  } else {
    release(); // the input only renders after hydration: no early choice is possible
  }
});

test("download a plan file, then open it from My Plans: a NEW plan with the same content", async ({ stubbed: page }, testInfo) => {
  const original = await startPlan(page, "Round trip plan");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download plan file" }).first().click(),
  ]);
  expect(download.suggestedFilename()).toBe("planumn-Round-trip-plan.planumn.json");
  const file = testInfo.outputPath("plan.planumn.json");
  await download.saveAs(file);
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(saved).toMatchObject({ title: "Round trip plan", id: null, user_id: null });

  await page.goto("/plans");
  await page.getByLabel("Plan file").setInputFiles(file);
  await expect(page).toHaveURL(LOCAL_URL);
  expect(page.url()).not.toBe(original);
  await expect(TITLE(page)).toHaveValue("Round trip plan");
  await expect(toast(page)).toContainText("Saved in your browser");

  // Both plans are in the list now.
  await page.goto("/plans");
  await expect(page.getByRole("link", { name: "Round trip plan", exact: true })).toHaveCount(2);
});

test("opening a file that is not a plan says so and creates nothing", async ({ stubbed: page }, testInfo) => {
  await page.goto("/plans");
  const bad = testInfo.outputPath("bad.planumn.json");
  fs.writeFileSync(bad, JSON.stringify({ title: "nope" }));
  await page.getByLabel("Plan file").setInputFiles(bad);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("not a valid Planumn plan file");
  await expect(page).toHaveURL(/\/plans$/);
  expect(await page.evaluate(() => localStorage.getItem("planumn:plans:v1"))).toBeNull();
});

test("at 375px the banner and toast cause no horizontal overflow and stay on screen", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await startPlan(page);
  await expect(toast(page)).toBeVisible();
  await expect(banner(page)).toBeVisible();
  await expect(banner(page).getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await expect(banner(page).getByRole("button", { name: "Download", exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => {
    const widest = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, document.querySelector("main")!.scrollWidth);
    return widest - window.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  for (const el of [toast(page), banner(page)]) {
    const box = (await el.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }
  // Download lives in the More menu on phones.
  await page.getByRole("button", { name: "More plan actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Download plan file" })).toBeVisible();
});

test("Delete forever asks first: Cancel keeps the plan, confirming removes it", async ({ stubbed: page }) => {
  await startPlan(page, "Doomed plan");
  await page.goto("/plans");
  await page.getByRole("button", { name: "Move to bin" }).click();
  await page.getByRole("radio", { name: /Recycle bin \(1\)/ }).click();

  await page.getByRole("button", { name: "Delete forever" }).click();
  const dialog = page.getByRole("dialog", { name: "Permanently delete “Doomed plan”?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Doomed plan" })).toBeVisible();

  await page.getByRole("button", { name: "Delete forever" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete forever" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Doomed plan" })).toHaveCount(0);
  // The dialog's opener went with the row: focus stays in the list (the section heading), not <body>.
  await expect(page.locator("#in-your-browser")).toBeFocused();
  await page.reload();
  await page.getByRole("radio", { name: /Recycle bin \(0\)/ }).click();
  await expect(page.getByText("Your recycle bin is empty.")).toBeVisible();
});

test("on desktop the In your browser chip sits right after the title text, and works from the keyboard", async ({ stubbed: page }) => {
  await startPlan(page, "Short");
  const title = (await TITLE(page).boundingBox())!;
  const chip = page.getByRole("button", { name: /In your browser/ });
  const box = (await chip.boundingBox())!;
  expect(box.x - (title.x + title.width)).toBeLessThan(24);
  expect(box.x).toBeLessThan(title.x + 500);
  await TITLE(page).press("Escape");
  await chip.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status").filter({ hasText: "Only saved in this browser." })).toBeVisible();
});
