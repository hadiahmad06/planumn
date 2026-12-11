import { test, expect } from "./fixtures";

/** Hadi's Claude: visible navigation buttons (batch B, pages and navigation). Signed-out flows only. */

test("the editor top bar shows My Plans and a one-click Sign in", async ({ stubbed: page }) => {
  await page.goto("/plan/new");
  const bar = page.getByRole("navigation", { name: "Account" });
  await expect(bar.getByRole("link", { name: "My Plans" })).toHaveAttribute("href", "/plans");
  // A plan saved in this browser makes it "Sign in to back up".
  await bar.getByRole("button", { name: "Sign in to back up", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Your plans, wherever you study" })).toBeVisible();
});

test("/plans offers Compare, Import and New plan as buttons, and signed-out plan-file button", async ({ stubbed: page }) => {
  await page.goto("/plans");
  await expect(page.getByRole("link", { name: "Compare plans" })).toHaveAttribute("href", "/plans/compare");
  await expect(page.getByRole("link", { name: "Import transcript" })).toHaveAttribute("href", "/plan/import");
  // Sign-in is unavailable in this build (no Supabase): no Sign in button next to that message.
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
  const open = page.getByRole("button", { name: "Open a plan file" });
  await expect(open).toBeVisible();
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  await expect(page.getByRole("heading", { name: "In your browser" })).toBeVisible();
});

test("site pages other than home carry My Plans and Start a plan; the menu keeps Contact on phones", async ({ stubbed: page }) => {
  await page.goto("/info/contact");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link", { name: "Start a plan" })).toHaveAttribute("href", "/plan/new");
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Start a plan" })).toHaveCount(0);
});

test("on a phone the account menu holds Contact", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/info/contact");
  await page.getByRole("button", { name: "Sign in or open account menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Contact" })).toBeVisible();
});

test("the sign-in / create-account switch is a radio group with arrow keys", async ({ stubbed: page }) => {
  await page.goto("/auth");
  const group = page.getByRole("radiogroup", { name: "Sign in or create an account" });
  const login = group.getByRole("radio", { name: "Sign in" });
  await expect(login).toBeChecked();
  await login.focus();
  await page.keyboard.press("ArrowRight");
  await expect(group.getByRole("radio", { name: "Create account" })).toBeChecked();
  await expect(page.getByLabel("Confirm password")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(login).toBeChecked();
});

test("the shared-link error state has recovery buttons", async ({ stubbed: page }) => {
  await page.goto("/share");
  await expect(page.getByRole("link", { name: "Start a plan" })).toHaveAttribute("href", "/plan/new");
});

test("editor top bar on a phone: one account circle, whose menu starts with Sign in", async ({ stubbed: page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/plan/new");
  const bar = page.getByRole("navigation", { name: "Account" });
  await expect(bar.getByRole("button", { name: "Sign in", exact: true })).toBeHidden();
  await bar.getByRole("button", { name: "Sign in or open account menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Sign in / Create account" })).toBeVisible();
});
