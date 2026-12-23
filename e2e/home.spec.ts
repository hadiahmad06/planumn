import { expect, test } from "./fixtures";
import { CATALOG_DATA_THROUGH } from "../src/domain/dataSources";

/** Home page (Hadi's Claude): the read-only plan preview, the calls to action and the feature cards. */

test("the home page shows a real, read-only plan preview and touches no storage or catalog route", async ({ stubbed: page }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");

  const preview = page.getByRole("figure");
  await expect(preview).toContainText("CSCI 1133");
  await expect(preview).toContainText("Fall 2027");
  await expect(preview).toContainText("Mathematics Core");
  // Inert and hidden from assistive tech: nothing in it is focusable, so the caption is its alternative.
  await expect(preview.locator("[inert]")).toHaveAttribute("aria-hidden", "true");
  await expect(preview.getByRole("button")).toHaveCount(0);
  await expect(preview.getByText("Example plan with real UMN courses, shown read-only.")).toBeVisible();

  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(requests.filter((p) => p.startsWith("/api/"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("calls to action are real buttons that go where they say", async ({ stubbed: page }) => {
  await page.goto("/");
  const start = page.getByRole("link", { name: "Start planning" });
  const box = (await start.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await expect(start).toHaveAttribute("href", "/plan/new");
  await expect(page.getByRole("link", { name: "Import a transcript" }).first()).toHaveAttribute("href", "/plan/import");
  await expect(page.getByRole("link", { name: "Plans in your browser" })).toHaveAttribute("href", "/plans");
  await expect(page.getByRole("button", { name: "Watch demo" })).toBeVisible();

  // Keyboard focus shows a ring.
  await start.focus();
  await expect(start).toHaveCSS("outline-style", "solid");
});

test("the sign-in link opens the account dialog", async ({ stubbed: page }) => {
  await page.goto("/");
  const signIn = page.getByRole("link", { name: "Sign in", exact: true });
  // Before hydration the link navigates to /auth (see the next test); wait until the client has taken it over.
  await expect(signIn).toHaveAttribute("data-hydrated", "true");
  await signIn.click();
  await expect(page.getByRole("dialog", { name: "Your plans, wherever you study" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("a click on the sign-in link before the page hydrates still reaches sign-in", async ({ stubbed: page }) => {
  // Hold every script back so the click lands on the server-rendered HTML, as on a slow connection.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\.js(\?.*)?$/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const signIn = page.getByRole("link", { name: "Sign in", exact: true });
  await expect(signIn).toHaveAttribute("href", "/auth");
  await expect(signIn).toHaveAttribute("data-hydrated", "false");
  await signIn.click();
  release();
  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole("heading", { name: "Keep your plans close." })).toBeVisible();
});

test("feature cards describe the tools, link only where a page exists, and keep the disclaimer", async ({ stubbed: page }) => {
  await page.goto("/");
  const features = page.getByRole("region", { name: "Everything between you and graduation." });
  for (const name of ["Requirements, tracked", "Autofill what’s left", "Double-dip finder", "Minor finder", "Know a course first", "Plan check", "Import your transcript", "Share a snapshot", "Compare and recover"])
    await expect(features.getByRole("heading", { name })).toBeVisible();
  await expect(features.getByRole("link", { name: "Compare plans" })).toHaveAttribute("href", "/plans/compare");
  await expect(features.getByRole("link")).toHaveCount(2);
  // APAS import is behind a flag that is off in production builds: never advertised here.
  await expect(page.getByText(/APAS/)).toHaveCount(0);
  await expect(page.getByText(`not an official UMN degree audit. Catalog and grade data currently run through ${CATALOG_DATA_THROUGH}`)).toBeVisible();
});

test("no horizontal scroll on a phone", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

/** Cloudflare Web Analytics (Hadi's Claude): the beacon is on public pages and off sign-in and share pages. */
test("the Cloudflare beacon loads on the home page but not on /auth or /share", async ({ stubbed: page }) => {
  const beacon = 'script[src="https://static.cloudflareinsights.com/beacon.min.js"]';
  await page.goto("/");
  await expect(page.locator(beacon)).toHaveAttribute("data-cf-beacon", /"token":"b2e48285a8b04e26aee0bbc6ada9b260"/);
  for (const path of ["/auth", "/share"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.locator(beacon)).toHaveCount(0);
  }
});
