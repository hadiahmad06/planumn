import { mkdirSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { createEmptyPlan } from "../../src/domain/plan";
import { THEME_KEY } from "../../src/features/theme/preferences";
import { expectNoSupabaseProject, freshTerms, openSeeded, seededPlan, COURSES, stubBackends } from "../fixtures";
import type { CellResult } from "./aggregate";
import { buildCells, contextOptions, type AuditCell } from "./cells";
import { heavy1, heavy2, seedDisplaySettings, stubHeavy, type HeavyFixture } from "./fixtures";
import { accountPlan, sessionCookie, STUB_URL, stubAdmin } from "./supabaseStub";
import type { Detector, Finding, ScrollPos } from "./types";

/**
 * The UI audit's cell runner (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §4–§5).
 * One test per cell in `cells.ts`: a fresh browser context with the cell's viewport, theme, View settings, touch,
 * reduced motion, forced colors and (emulated) 200 % zoom; the cell's page opened and settled; then, at top, middle and
 * bottom of the page scroller and of the requirements rail, every module in `detectors/*.ts` is run and its findings
 * stamped with the scroll position. Results go to `out/cells/<id>.json`; the global teardown merges them into
 * `out/findings.json` and `out/summary.md`. Screenshots (kind H) for the edge set and a seeded 10 % of the pairwise set
 * go to `out/shots/<cell>-<scroll>.png` at deviceScaleFactor 2.
 *
 * Env: `E2E_AUDIT_SEED`; `E2E_AUDIT_SET=edge|pairwise|all`; `E2E_AUDIT_ONLY=<substring of a cell id>`;
 * `E2E_AUDIT_SIGNED_IN=1` when the served build is the signed-in one (then only the signed-in cells run, and the
 * other cells are skipped; against the plain build the signed-in cells are skipped).
 */
const OUT = join(process.cwd(), "e2e", "ui-audit", "out");
const signedInBuild = process.env.E2E_AUDIT_SIGNED_IN === "1";
const SET = process.env.E2E_AUDIT_SET ?? "all";
const ONLY = process.env.E2E_AUDIT_ONLY ?? "";
const PLAN_IDS = { heavy1: "7a1d2c3e-0000-4000-8000-00000000b001", heavy2: "7a1d2c3e-0000-4000-8000-00000000b002", smoke: "7a1d2c3e-0000-4000-8000-00000000b003" };

const test = base.extend<object, { guard: void }>({
  guard: [
    async ({ browser }, provide, workerInfo) => {
      // The plain build must have no Supabase project (the main suite's guard); the signed-in build has one by design.
      if (!signedInBuild) await expectNoSupabaseProject(browser, workerInfo.project.use.baseURL ?? "http://localhost:3731");
      await provide();
    },
    { scope: "worker", auto: true },
  ],
});
test.describe.configure({ mode: "parallel" });

/** Detector modules found in detectors/*.ts, loaded dynamically so other workers' detectors plug in. */
async function loadDetectors(): Promise<{ name: string; run: Detector }[]> {
  const dir = join(process.cwd(), "e2e", "ui-audit", "detectors");
  if (!existsSync(dir)) return [];
  const out: { name: string; run: Detector }[] = [];
  for (const file of readdirSync(dir).filter((f) => /^[a-z][a-z0-9-]*\.ts$/.test(f) && !f.endsWith(".test.ts")).sort()) {
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(join(dir, file)).href)) as Record<string, unknown>;
    const name = file.replace(/\.ts$/, "");
    const fns = Object.values(mod).filter((v): v is Detector => typeof v === "function");
    const pick = (mod.default ?? mod.detect ?? mod.detector ?? mod.run ?? mod[`detect${name.toUpperCase()}`] ?? fns[0]) as Detector | undefined;
    if (typeof pick === "function") out.push({ name, run: pick });
  }
  return out;
}

const cells = buildCells().cells.filter((c) => (SET === "all" || c.set === SET) && c.id.includes(ONLY));

function skipReason(cell: AuditCell): string | null {
  if (cell.who === "signed-in" && !signedInBuild) return "signed-in cell: the served build has no Supabase stub (set E2E_AUDIT_SIGNED_IN=1 with a build made against it)";
  if (cell.who !== "signed-in" && signedInBuild) return "signed-out cell: runs against the plain build, not the signed-in one";
  return null;
}

async function settle(page: Page, expectCards: boolean) {
  await page.waitForLoadState("domcontentloaded");
  if (expectCards) await page.locator("[data-course-card]").first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready).catch(() => undefined);
  await page.waitForTimeout(600);
}

async function openCell(page: Page, context: BrowserContext, cell: AuditCell, baseURL: string, notes: string[]) {
  await context.addInitScript(([key, theme]) => {
    try {
      localStorage.setItem(key, theme);
    } catch {
      /* opaque origin */
    }
  }, [THEME_KEY, cell.theme] as const);
  await stubBackends(page, baseURL);
  if (signedInBuild) await page.route((url) => url.origin === STUB_URL, (route) => route.continue());
  const fx: HeavyFixture | null = cell.plan === "heavy1" ? await heavy1() : cell.plan === "heavy2" ? await heavy2() : null;
  const view = (fixture: HeavyFixture | null) => ({
    hiddenSeasons: cell.hideSummers ? ["summer"] : fixture ? [] : [],
    layout: cell.layout,
    hidePastYears: cell.hidePastYears,
  });
  if (fx) await stubHeavy(page, fx);
  const [fall] = freshTerms();
  const plan = fx?.plan ?? (cell.plan === "smoke" ? seededPlan({ [fall]: [COURSES.csci1933.id, COURSES.csci2011.id] }) : { ...createEmptyPlan(), title: "Empty plan" });

  const openEditor = async (id?: string) => {
    await seedDisplaySettings(page, view(fx));
    await openSeeded(page, plan, id);
    await settle(page, plan.semesters.some((s) => s.courses.length > 0));
  };
  switch (cell.page) {
    case "editor": {
      if (cell.who === "signed-in") {
        await context.addCookies([sessionCookie()]);
        await stubAdmin.reset([accountPlan(plan, PLAN_IDS.heavy1)]);
        await seedDisplaySettings(page, view(fx));
        await page.goto(`/plan/${PLAN_IDS.heavy1}`);
        await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible();
        await settle(page, true);
      } else await openEditor();
      if (cell.hideCompleted) {
        const box = page.getByLabel("Hide completed requirements").first();
        if (!(await box.isVisible().catch(() => false))) {
          // Phones: the rail is a collapsed section above the schedule.
          await page.getByRole("button", { name: /^Requirements/ }).first().click({ timeout: 3000 }).catch(() => undefined);
        }
        if (await box.isVisible().catch(() => false)) await box.check();
        else notes.push("hideCompleted: the checkbox was not reachable, so completed requirements stay shown");
        await page.waitForTimeout(300);
      }
      break;
    }
    case "my-plans": {
      await context.addCookies([sessionCookie()]);
      const [h1, h2] = [await heavy1(), await heavy2()];
      await stubAdmin.reset([accountPlan(h2.plan, PLAN_IDS.heavy2), accountPlan(h1.plan, PLAN_IDS.heavy1), accountPlan({ ...seededPlan({ [fall]: [COURSES.csci1933.id] }) }, PLAN_IDS.smoke)]);
      await stubHeavy(page, h1);
      await page.goto("/plans");
      await page.getByRole("link", { name: /Account plan|Chicano|Electrical/ }).first().waitFor({ timeout: 20_000 }).catch(() => notes.push("my plans: no plan link appeared"));
      await settle(page, false);
      break;
    }
    case "share": {
      await seedDisplaySettings(page, view(fx));
      await openSeeded(page, plan);
      await settle(page, true);
      await page.getByRole("button", { name: "Share snapshot" }).click();
      const url = await page.locator("#snapshot-link").inputValue();
      await page.goto(url);
      await settle(page, false);
      break;
    }
    default:
      await page.goto(cell.path ?? "/");
      await settle(page, false);
  }
}

/** Scroll states for the cell: page scroller (and the rail on desktop editor), each at top, middle, bottom. */
async function scrollTo(page: Page, scroller: "page" | "rail", pos: ScrollPos, editor: boolean): Promise<{ max: number }> {
  return page.evaluate(
    async ([scroller, pos, editor]) => {
      const main = document.querySelector("main");
      const aside = document.querySelector("aside");
      const target = scroller === "rail" ? aside : editor && main ? main : document.scrollingElement;
      if (!target) return { max: 0 };
      if (scroller === "rail" && editor && main) main.scrollTo({ top: 0, behavior: "instant" });
      const max = Math.max(0, target.scrollHeight - target.clientHeight);
      target.scrollTo({ top: pos === "top" ? 0 : pos === "middle" ? Math.round(max / 2) : max, behavior: "instant" });
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => setTimeout(r, 200));
      (window as unknown as { __audit: unknown }).__audit = { scroller, pos };
      return { max };
    },
    [scroller, pos, editor] as const,
  );
}

for (const cell of cells) {
  test(`cell ${cell.id}`, async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    mkdirSync(join(OUT, "cells"), { recursive: true });
    const file = join(OUT, "cells", `${cell.id}.json`);
    const started = Date.now();
    const result: CellResult = { cell, status: "ran", notes: [], errors: [], findings: [], shots: [], ms: 0, detectors: [] };
    const reason = skipReason(cell);
    if (reason) {
      // A skip never overwrites a real result from another run (the plain-build and signed-in-build runs share the folder).
      if (!existsSync(file)) writeFileSync(file, JSON.stringify({ ...result, status: "skipped", reason }));
      test.info().annotations.push({ type: "skipped", description: reason });
      return;
    }
    const origin = baseURL ?? "http://localhost:3731";
    if (signedInBuild) expect(new URL(origin).hostname, "the stub's session cookie is set for localhost").toBe("localhost");
    const detectors = await loadDetectors();
    result.detectors = detectors.map((d) => d.name);
    const context = await browser.newContext({ ...contextOptions(cell), baseURL: origin });
    const page = await context.newPage();
    try {
      await openCell(page, context, cell, origin, result.notes);
      result.media = await page.evaluate(() => ({ hoverNone: matchMedia("(hover: none)").matches, pointerCoarse: matchMedia("(pointer: coarse)").matches, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches, forcedColors: matchMedia("(forced-colors: active)").matches, dark: document.documentElement.dataset.theme === "dark" || matchMedia("(prefers-color-scheme: dark)").matches }));
      if (result.media.hoverNone !== cell.touch) result.notes.push(`hover: none is ${result.media.hoverNone}, the cell asks for touch=${cell.touch}`);
      const editor = cell.page === "editor";
      const hasRail = editor && (await page.locator("aside").count()) > 0;
      const states: { scroller: "page" | "rail"; pos: ScrollPos }[] = [];
      for (const scroller of hasRail ? (["page", "rail"] as const) : (["page"] as const)) {
        const { max } = await scrollTo(page, scroller, "top", editor);
        if (max < 4) {
          states.push({ scroller, pos: "top" });
          result.notes.push(`${scroller} does not scroll, so only the top was sampled`);
        } else for (const pos of ["top", "middle", "bottom"] as const) states.push({ scroller, pos });
      }
      for (const st of states) {
        for (const d of detectors) {
          await scrollTo(page, st.scroller, st.pos, editor);
          await page.mouse.move(1, 1);
          const t0 = Date.now();
          try {
            const found = await Promise.race<Finding[]>([
              d.run(page, cell),
              new Promise<Finding[]>((_, reject) => setTimeout(() => reject(new Error("timed out after 90s")), 90_000)),
            ]);
            for (const f of found) {
              f.cell = cell.id;
              f.where = { ...f.where, scroll: st.pos };
              if (st.scroller === "rail") f.data = { ...f.data, scroller: "rail" };
              result.findings.push(f);
            }
          } catch (error) {
            result.errors.push(`detector ${d.name} at ${st.scroller}/${st.pos}: ${String(error).split("\n")[0]} (${Date.now() - t0}ms)`);
          }
          await page.keyboard.press("Escape").catch(() => undefined);
        }
        if (cell.screenshots && st.scroller === "page") {
          await scrollTo(page, "page", st.pos, editor);
          mkdirSync(join(OUT, "shots"), { recursive: true });
          const shot = join(OUT, "shots", `${cell.id}-${st.pos}.png`);
          await page.screenshot({ path: shot });
          result.shots.push(shot);
        }
      }
    } catch (error) {
      result.errors.push(`cell failed: ${String(error).split("\n")[0]}`);
    } finally {
      result.ms = Date.now() - started;
      writeFileSync(file, JSON.stringify(result));
      await context.close();
    }
    expect(result.errors.filter((e) => e.startsWith("cell failed")), "the cell's page opened and settled").toEqual([]);
  });
}

// Keeps the runner honest when the filter matches nothing.
test("cell list is not empty", () => {
  test.skip(cells.length === 0, "no cell matches E2E_AUDIT_SET / E2E_AUDIT_ONLY");
  expect(cells.length).toBeGreaterThan(0);
});
