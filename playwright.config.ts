import { defineConfig, devices } from "@playwright/test";

/**
 * A3 smoke suite (Hadi's Claude, 2026-11-22). Signed-out flows with browser autosave; every
 * CourseDog-backed route is stubbed in `e2e/fixtures.ts`, and requests to other hosts are aborted.
 *
 * Runs against a production build (`next build && next start`). When an agent runs it, `next build`
 * may stop once with Next.js's `SecurityFatalError` (docs/agent/launch-plan.md, "Known blocker");
 * running the build again continues. CI is unaffected.
 *
 * Env:
 * - `E2E_SKIP_BUILD=1`: serve the existing `.next` build with `next start` (CI builds in its own step).
 * - `E2E_SERVER=dev`: run against `next dev` instead (quicker while writing tests). Best effort: on a busy
 *   shared machine `next dev` has been seen reloading a page over and over (HMR full reloads with no
 *   source change; L13 PR). CI and the acceptance runs use the production build.
 * - `E2E_PORT` (default 3101): port for the app server. If anything already listens there, the run stops
 *   instead of silently testing that server (it may be another worktree's, or have Supabase set); pick
 *   another port or stop it (L13, Hadi's Claude, 2026-11-22).
 * - `E2E_BASE_URL`: test an already-running server instead of starting one. This is the only way to reuse
 *   a server; the Supabase guard in `e2e/fixtures.ts` still checks it.
 * - `E2E_UI_AUDIT=1`: adds the `ui-audit` and `signed-in` projects (e2e/ui-audit/, docs/agent/ui-audit-plan.md step 0) and
 *   starts their fake Supabase server (`E2E_SUPABASE_STUB_PORT`, default 3811). Off by default, so `npm run e2e` and CI
 *   run the same two projects as before. `ui-audit` runs against the plain build (no Supabase); `signed-in` needs a
 *   build made with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3811 NEXT_PUBLIC_SUPABASE_ANON_KEY=e2e-stub-anon-key`
 *   (`E2E_SIGNED_IN_BUILD=1` sets those for the build the webServer runs). Run one with `--project=ui-audit` or `--project=signed-in`.
 * - `PW_CHROMIUM_PATH`: a local Chromium to use instead of Playwright's download
 *   (e.g. /opt/pw-browsers/chromium). CI installs Chromium with `npx playwright install`.
 */
const port = Number(process.env.E2E_PORT ?? 3101);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const uiAudit = process.env.E2E_UI_AUDIT === "1";
const signedInBuild = process.env.E2E_SIGNED_IN_BUILD === "1";
const stubPort = process.env.E2E_SUPABASE_STUB_PORT ?? "3811";
const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };
const command =
  process.env.E2E_SERVER === "dev"
    ? `npx next dev -p ${port}`
    : process.env.E2E_SKIP_BUILD
      ? `npx next start -p ${port}`
      : `npx next build && npx next start -p ${port}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // A few workers: other builds share this machine, and `next dev` compiles each route on first use.
  workers: process.env.CI ? 2 : 3,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "off",
    launchOptions: executablePath ? { executablePath } : {},
  },
  // Starts the fake Supabase server only when E2E_UI_AUDIT=1.
  globalSetup: "./e2e/ui-audit/globalSetup.ts",
  projects: [
    { name: "desktop", use: desktop, testIgnore: [/mobile\.spec\.ts/, /ui-audit\//] },
    { name: "mobile", use: { ...devices["Pixel 7"], browserName: "chromium" }, testMatch: /mobile\.spec\.ts/ },
    ...(uiAudit
      ? [
          { name: "ui-audit", use: desktop, testMatch: /ui-audit\/(heavy|detectors\.canaries|detectors\.harness)\.spec\.ts/ },
          { name: "signed-in", use: desktop, testMatch: /ui-audit\/signedIn\.spec\.ts/ },
        ]
      : []),
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command,
        url: `${baseURL}/api/departments`,
        // Never reuse a running server: only `E2E_BASE_URL` opts into one (L13).
        reuseExistingServer: false,
        timeout: 180_000,
        env: {
          NEXT_TELEMETRY_DISABLED: "1",
          // Signed out: no Supabase project, so the app uses browser autosave. These only reach a build the
          // webServer runs itself (`next build` inlines them); CI blanks its own build step too, and the
          // fixtures fail on any Supabase project in what's served.
          NEXT_PUBLIC_SUPABASE_URL: signedInBuild ? `http://127.0.0.1:${stubPort}` : "",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: signedInBuild ? "e2e-stub-anon-key" : "",
        },
      },
});
