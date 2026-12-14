import { test as base, expect } from "@playwright/test";
import { stubBackends, semester } from "../fixtures";
import { heavy2, stubHeavy } from "./fixtures";
import { accountPlan, sessionCookie, STUB_URL, stubAdmin } from "./supabaseStub";

/**
 * Signed-in smoke specs (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §4): the app against the fake Supabase
 * server in `./supabaseStub.ts`. Runs in the `signed-in` project, which needs a build made with
 * `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3811` (the main e2e job refuses such a build, by design: this file does not
 * use its `test` fixture). Opened on `localhost`, with the stub's `sb-127-auth-token` cookie.
 */
const PLAN_ID = "7a1d2c3e-0000-4000-8000-00000000a001";

const test = base.extend<{ signedIn: import("@playwright/test").Page }>({
  signedIn: async ({ page, context, baseURL }, provide) => {
    const origin = new URL(baseURL ?? "http://localhost:3699");
    expect(origin.hostname, "the cookie is set for localhost; open the app there").toBe("localhost");
    const fx = await heavy2();
    await stubAdmin.reset([accountPlan({ ...fx.plan, title: "Account plan (heavy 2)" }, PLAN_ID)]);
    await context.addCookies([sessionCookie()]);
    await stubBackends(page, baseURL ?? "http://localhost:3699");
    await stubHeavy(page, fx);
    // The browser's own auth calls go to the stub; stubBackends aborts every other foreign host.
    await page.route((url) => url.origin === STUB_URL, (route) => route.continue());
    await provide(page);
  },
});

test("My Plans lists the account's plan and opening it shows the editor", async ({ signedIn: page }) => {
  await page.goto("/plans");
  const open = page.getByRole("link", { name: /Account plan \(heavy 2\)/ }).first();
  await expect(open).toBeVisible();
  await expect(page.getByText("Sign-in is unavailable. Please try again later.")).toHaveCount(0);
  await open.click();
  await expect(page).toHaveURL(new RegExp(`/plan/${PLAN_ID}$`));
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
  const fx = await heavy2();
  for (const term of fx.terms.filter((t) => !t.endsWith("5"))) await expect(semester(page, term)).toBeVisible();
  await expect(page.getByRole("region", { name: "Prior credit (AP, IB, transfer)", exact: true })).toBeVisible();
  // The app read the plan through the stub, scoped to the stub's user.
  const { log } = await stubAdmin.state();
  expect(log.some((l) => l.startsWith("GET /rest/v1/plans_v2") && l.includes("user_id=eq.11111111"))).toBe(true);
  expect(log.some((l) => l.startsWith("GET /rest/v1/plans_v2") && l.includes(`id=eq.${PLAN_ID}`))).toBe(true);
});
