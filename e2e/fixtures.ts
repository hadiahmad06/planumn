import { test as base, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { createEmptyPlan, type Plan } from "../src/domain/plan";
import type { Program } from "../src/domain/requirements";
import { termLabel, type TermCode } from "../src/domain/terms";
import { PLANS_INDEX_KEY, planKey } from "../src/features/plans/localRepository";

/**
 * Shared setup for the A3 smoke suite (Hadi's Claude, 2026-11-22).
 *
 * Nothing here needs the network: routes backed by UMN's CourseDog API are answered from the fixtures
 * below, and any request to a host other than the app (Supabase, analytics, fonts) is aborted. Routes
 * that only read the bundled `data/catalog.db` (search, course details, departments) run
 * for real, so the suite exercises the actual catalog queries.
 *
 * Supabase guard (L13, Hadi's Claude, 2026-11-22): the suite must run against an app with no Supabase
 * project. `NEXT_PUBLIC_SUPABASE_*` are inlined at build time, so blanking them on `next start` proves
 * nothing about an existing `.next` (`E2E_SKIP_BUILD=1`), a `.env.local`, or `E2E_BASE_URL`. Two checks:
 * - every test fails if its page sends any request or opens any websocket to a Supabase host;
 * - each worker first loads `/plans` and fails every test it runs if a served script names a Supabase
 *   host, or if the browser bundle's auth config is set (signed-out `/plans` then shows "Sign-in is
 *   unavailable" only when `authConfig()` returned null, i.e. the inlined URL or key is empty).
 */

/** Real catalog ids from `data/catalog.db`. */
export const COURSES = {
  csci1933: { id: 94, code: "CSCI 1933", title: "Introduction to Algorithms and Data Structures" },
  csci2011: { id: 77, code: "CSCI 2011", title: "Discrete Structures of Computer Science" },
  csci2041: { id: 1473, code: "CSCI 2041", title: "Advanced Programming Principles" },
} as const;

/** The program picked in the flows (a real CourseDog program group id from programOptions.json). */
export const PROGRAM = { id: "019627107", name: "Computer Science B.S. Comp.Sc." } as const;

/**
 * CSCI 2041 is given a fall-only offering history (Fall 2017 – Fall 2024), so the ‹ › arrows have one
 * right answer whatever the catalog says after a data refresh: Fall → the next Fall.
 */
export const FALL_ONLY_TERMS = ["1179", "1189", "1199", "1209", "1219", "1229", "1239", "1249"];

const option = (c: (typeof COURSES)[keyof typeof COURSES]) => ({
  groupId: `e2e-${c.id}`,
  courseId: c.id,
  code: c.code,
  title: c.title,
  credits: { min: 4, max: 4 },
  rows: [{ courseId: c.id, code: c.code, title: c.title, credits: { min: 4, max: 4 } }],
});

/** Stand-in for `GET /api/programs/:id` (normally CourseDog, normalized server-side). */
export const PROGRAM_FIXTURE: Program = {
  id: PROGRAM.id,
  name: PROGRAM.name,
  type: "Major",
  requirements: [
    {
      id: "e2e-core",
      name: "Lower division core",
      notes: null,
      rules: [
        {
          id: "e2e-core-courses",
          kind: "courses",
          name: "Take all of these courses",
          notes: null,
          choices: [{ options: [option(COURSES.csci1933)] }, { options: [option(COURSES.csci2011)] }, { options: [option(COURSES.csci2041)] }],
          minCourses: 3,
          minCredits: 0,
        },
      ],
    },
  ],
};

/** Hosts of Supabase projects (`<ref>.supabase.co`, and the older `.supabase.in`). */
const SUPABASE_HOST = /(^|\.)supabase\.(co|in)$/i;
/** The same, as it would appear inlined in a script. */
const SUPABASE_IN_SCRIPT = /[a-z0-9-]+\.supabase\.(co|in)\b/i;

/**
 * Stub every CourseDog-backed route and block other hosts. Call before the first navigation.
 * Returns the Supabase URLs the page tried to reach (blocked, and checked by the `stubbed` fixture).
 */
export async function stubBackends(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const supabase: string[] = [];
  page.on("websocket", (ws) => {
    if (SUPABASE_HOST.test(new URL(ws.url()).hostname)) supabase.push(ws.url());
  });
  await page.route(
    (url) => url.origin !== origin && /^https?:$/.test(url.protocol),
    (route) => {
      const url = route.request().url();
      if (SUPABASE_HOST.test(new URL(url).hostname)) supabase.push(url);
      return route.abort("blockedbyclient");
    },
  );
  await page.route("**/api/programs/*", (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop() ?? "");
    return id === PROGRAM.id
      ? route.fulfill({ json: PROGRAM_FIXTURE })
      : route.fulfill({ status: 404, json: { error: "Program not found" } });
  });
  // Lib Ed designations: no designations for any course.
  await page.route("**/api/libed?*", (route) => {
    const ids = (new URL(route.request().url()).searchParams.get("ids") ?? "").split(",").filter(Boolean);
    return route.fulfill({ json: Object.fromEntries(ids.map((id) => [id, []])) });
  });
  await page.route("**/api/minors?*", (route) => route.fulfill({ json: { checked: 0, minors: [] } }));
  await page.route("**/api/catalog-check", (route) =>
    route.fulfill({ json: { items: [], unavailable: [], checkedAt: new Date().toISOString() } }),
  );
  // Course details come from the real catalog; only CSCI 2041's offering history is pinned.
  await page.route("**/api/courses?*", async (route) => {
    try {
      const response = await route.fetch();
      const body = (await response.json()) as { id: number; termsOffered: string[] }[];
      for (const c of body) if (c.id === COURSES.csci2041.id) c.termsOffered = FALL_ONLY_TERMS;
      await route.fulfill({ response, json: body });
    } catch (error) {
      // A reload or the end of the test cancels the request mid-flight; nothing is waiting for it then.
      if (!page.isClosed() && !/disposed|closed|cancel/i.test(String(error))) throw error;
    }
  });
  return supabase;
}

/** Fail if the app at `baseURL` was built or is served with a Supabase project (see the top of this file). */
export async function expectNoSupabaseProject(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    const requests = await stubBackends(page, baseURL);
    // Script URLs, fetched again below: a live response's body is gone once the page navigates.
    const scripts = new Set<string>();
    page.on("request", (r) => {
      if (r.resourceType() === "script" && new URL(r.url()).origin === new URL(baseURL).origin) scripts.add(r.url());
    });
    await page.goto("/plans");
    await expect(
      page.getByText("Sign-in is unavailable. Please try again later."),
      "the served browser bundle has a Supabase URL and key (built with NEXT_PUBLIC_SUPABASE_* set?)",
    ).toBeVisible();
    expect(scripts.size, "scripts served for /plans").toBeGreaterThan(0);
    // One request at a time (#121 review H2): every worker runs this while the other workers' first
    // tests are loading, and a burst of parallel script fetches slowed their hydration on `wrangler dev`.
    for (const url of scripts) {
      const host = (await (await context.request.get(url)).text()).match(SUPABASE_IN_SCRIPT)?.[0];
      expect(host, `${url} names a Supabase host`).toBeUndefined();
    }
    expect(requests, "requests to Supabase").toEqual([]);
  } finally {
    await context.close();
  }
}

/**
 * Press "Throw a test error" on an error-check page and wait for `alert` (#121 review H2, Hadi's Claude).
 * The button is server-rendered, so a click that lands before hydration does nothing (no crash, no
 * report). The app has no hydration marker, so click again until the boundary shows. A retried click
 * never adds a crash: the first one did nothing, and once the page has crashed the button is gone.
 */
export async function throwTestError(page: Page, alert: Locator) {
  const button = page.getByRole("button", { name: "Throw a test error" });
  await expect(async () => {
    if (await button.isVisible()) await button.click({ timeout: 2_000 });
    await expect(alert).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** Terms of a fresh plan made today: Fall of this year, then 4 years of Fall/Spring/Summer. */
export function freshTerms(): TermCode[] {
  return createEmptyPlan().semesters.map((s) => s.index);
}

export const label = termLabel;

/** A plan as the app would autosave it, with courses placed by term. */
export function seededPlan(courses: Partial<Record<TermCode, number[]>>, title = "Smoke test plan"): Plan {
  const plan = createEmptyPlan();
  plan.title = title;
  plan.programs = [PROGRAM.id];
  for (const s of plan.semesters) s.courses = (courses[s.index] ?? []).map((id) => ({ id, lock: "unlocked" as const }));
  return plan;
}

export const SEEDED_ID = "local-e2e-seed";

/** Put `plan` in this browser's saved plans (as a browser plan) and open it in the editor at /plan/local/<uuid>. */
export async function openSeeded(page: Page, plan: Plan, id = SEEDED_ID) {
  const saved = { ...plan, id };
  const entry = { id, title: saved.title, last_updated: saved.last_updated, deletion_scheduled_at: null };
  // Seed once per tab (a sessionStorage flag), so later reloads read what the app itself saved.
  await page.addInitScript(
    ([flag, key, value, indexKey, entryJson]) => {
      try {
        if (window.location.protocol.startsWith("http") && !sessionStorage.getItem(flag)) {
          localStorage.setItem(key, value);
          const index = JSON.parse(localStorage.getItem(indexKey) ?? "[]");
          localStorage.setItem(indexKey, JSON.stringify([JSON.parse(entryJson), ...index.filter((e: { id: string }) => e.id !== JSON.parse(entryJson).id)]));
          sessionStorage.setItem(flag, "1");
        }
      } catch {
        /* about:blank and other opaque origins have no storage. */
      }
    },
    [`e2e:seeded:${id}`, planKey(id), JSON.stringify(saved), PLANS_INDEX_KEY, JSON.stringify(entry)] as const,
  );
  await page.goto(`/plan/local/${id.slice("local-".length)}`);
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
}

/**
 * Wait until a finished drag no longer swallows clicks. dnd-kit keeps a capture-phase `click` blocker on the
 * document for 50 ms after a drop (`detach()` in @dnd-kit/core) so the click a drag leaves behind doesn't
 * activate whatever is under the pointer. A real click inside that window is eaten, which a fast test (or a
 * main thread that is starved of its timer) can hit. Probe with a synthetic click on a detached-from-the-app
 * element instead of sleeping: it reaches a bubble listener on the document only once the blocker is gone.
 */
export async function dragSettled(page: Page) {
  await page.waitForFunction(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    let heard = false;
    const listen = () => (heard = true);
    document.addEventListener("click", listen);
    probe.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    document.removeEventListener("click", listen);
    probe.remove();
    return heard;
  });
}

/** The browser plan open at the current /plan/local/<uuid> URL, as stored. */
export function storedPlan(page: Page) {
  return page.evaluate(() => {
    const uuid = window.location.pathname.split("/").pop();
    const raw = localStorage.getItem(`planumn:plan:local-${uuid}`);
    return raw ? (JSON.parse(raw) as { title: string; semesters: { courses: unknown[] }[] }) : null;
  });
}

/** A semester's section in the schedule (each is a `<section aria-label="Fall 2026">`). */
export function semester(page: Page, term: TermCode) {
  return page.getByRole("region", { name: termLabel(term), exact: true });
}

/** A planned course card inside a semester. */
export function card(page: Page, term: TermCode, course: (typeof COURSES)[keyof typeof COURSES]) {
  return semester(page, term).getByRole("button", { name: new RegExp(`^${course.code} (Elective )?[\\d.]+(-[\\d.]+)? cr `) });
}

export const test = base.extend<{ stubbed: Page }, { noSupabaseProject: void }>({
  // Once per worker, before its first test; a failure fails every test in that worker.
  noSupabaseProject: [
    async ({ browser }, provide, workerInfo) => {
      await expectNoSupabaseProject(browser, workerInfo.project.use.baseURL ?? "http://localhost:3101");
      await provide();
    },
    { scope: "worker", auto: true },
  ],
  // `provide`, not `use`: the React hooks lint rule would read `use(page)` as a hook call.
  stubbed: async ({ page, baseURL }, provide) => {
    const supabase = await stubBackends(page, baseURL ?? "http://localhost:3101");
    await provide(page);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    expect(supabase, "the page tried to reach Supabase").toEqual([]);
  },
});

export { expect };
