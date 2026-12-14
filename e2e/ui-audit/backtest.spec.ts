import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { stubBackends } from "../fixtures";
import { detect as detectA } from "./detectors/a";
import { detect as detectB } from "./detectors/b";
import { PLANS_INDEX_KEY, planKey } from "../../src/features/plans/localRepository";
import { heavy1, seedDisplaySettings, stubHeavy, type HeavyFixture } from "./fixtures";
import type { Cell, Finding } from "./types";

/**
 * Back-tests (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5, "Detectors must show they can fail").
 * Runs detectors A and B from this tree against an OLD build of the app served at E2E_BASE_URL, and expects the defect each
 * report named. Only runs with `E2E_BACKTEST=223|240|252` (the commit that is being served):
 *   223: A on the parent of #223's merge: /plan scrolls past its end, the sr-only rail labels escape.
 *   240: A on #240's merge (build with NEXT_PUBLIC_APAS_IMPORT=1): /plan/apas is wider than a 375px viewport.
 *   252: B on v2/main before #252's sticky header: the plan title / Plan check are not reachable when scrolled.
 * Writes out/backtest-<n>.json with every finding, so a run that cannot show the defect still records what it saw.
 */
const WHICH = process.env.E2E_BACKTEST ?? "";
const cell = (id: string, width: Cell["width"]): Cell => ({ id, page: "editor", plan: "heavy1", theme: "light", width, layout: "years", hideSummers: false, hidePastYears: false, hideCompleted: false, who: "signed-out", touch: false, reducedMotion: false, zoom200: false, forcedColors: false });
const save = (name: string, data: unknown) => {
  const dir = join(process.cwd(), "e2e", "ui-audit", "out");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `backtest-${name}.json`), JSON.stringify(data, null, 1));
};
const seen = (found: Finding[]) => found.map((f) => `${f.severity}: ${f.summary}`);

/**
 * `openHeavy` for builds of different ages: stores the plan both ways the app has stored it (the single autosave slot of
 * early December, and plans by id), then opens /plan/local/<uuid>, or /plan/autosave on a build without that route.
 */
async function openHeavy(page: Page, fx: HeavyFixture, id = "local-e2e-heavy") {
  await stubHeavy(page, fx);
  await seedDisplaySettings(page, fx.display);
  const saved = { ...fx.plan, id };
  const entry = { id, title: saved.title, last_updated: saved.last_updated, deletion_scheduled_at: null };
  await page.addInitScript(([plan, planKeyName, indexKey, entryJson, flag]) => {
    try {
      if (!sessionStorage.getItem(flag)) {
        localStorage.setItem("planumn:autosave:v1", plan);
        localStorage.setItem(planKeyName, plan);
        localStorage.setItem(indexKey, JSON.stringify([JSON.parse(entryJson)]));
        sessionStorage.setItem(flag, "1");
      }
    } catch {
      /* opaque origin */
    }
  }, [JSON.stringify(saved), planKey(id), PLANS_INDEX_KEY, JSON.stringify(entry), `bt:seeded:${id}`] as const);
  const res = await page.goto(`/plan/local/${id.slice("local-".length)}`);
  if (!res || res.status() === 404) await page.goto("/plan/autosave");
  await expect(page.getByRole("combobox", { name: "Search courses" })).toBeVisible({ timeout: 30_000 });
}

async function scroll(page: Page, pos: "top" | "bottom") {
  await page.evaluate((pos) => {
    const t = document.querySelector("main") ?? document.scrollingElement!;
    t.scrollTo(0, pos === "top" ? 0 : t.scrollHeight);
    (window as unknown as { __audit: unknown }).__audit = { scroller: "page", pos };
  }, pos);
  await page.waitForTimeout(400);
}

test.describe("back-tests against old commits", () => {
  test.skip(!WHICH, "set E2E_BACKTEST=223|240|252 with an old build served at E2E_BASE_URL");

  test("#223: A flags /plan scrolling past its end (parent of 098b8a3)", async ({ page, baseURL }) => {
    test.skip(WHICH !== "223");
    await stubBackends(page, baseURL!);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openHeavy(page, await heavy1());
    await page.waitForTimeout(1500);
    const found = await detectA(page, cell("backtest-223", 1280));
    save("223", { build: "098b8a3^", findings: found });
    expect(found.some((f) => f.severity === "defect" && /scrolls past its last content|Absolutely positioned span\.sr-only/.test(f.summary)), JSON.stringify(seen(found))).toBe(true);
  });

  test("#240: A flags the 422px-wide APAS page at 375 (a559d9e)", async ({ page, baseURL }) => {
    test.skip(WHICH !== "240");
    await stubBackends(page, baseURL!);
    await page.setViewportSize({ width: 375, height: 812 });
    const html = readFileSync(join(process.cwd(), "src", "features", "apas", "__fixtures__", "apas-audit-fake.html"), "utf8");
    // A stand-in for the extension's bridge: answers hello, and sends the fake report when the page starts an import.
    await page.addInitScript((report) => {
      const post = (m: Record<string, unknown>) => window.postMessage({ source: "planumn-extension", ...m }, location.origin);
      window.addEventListener("message", (e) => {
        const d = e.data as { source?: string; type?: string; nonce?: string } | null;
        if (!d || d.source !== "planumn-page") return;
        if (d.type === "planumn:apas:hello") post({ type: "planumn:apas:ready", version: "backtest" });
        if (d.type === "planumn:apas:start") {
          post({ type: "planumn:apas:status", nonce: d.nonce, status: "opened" });
          post({ type: "planumn:apas:report", nonce: d.nonce, report: { html: report, url: "https://umn.uachieve.com/audit", title: "Degree audit", capturedAt: new Date().toISOString() } });
        }
      });
    }, html);
    await page.goto("/plan/apas");
    await page.getByRole("button", { name: /Import from APAS/ }).click();
    await expect(page.getByText(/Check this against your APAS/)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);
    const found = await detectA(page, { ...cell("backtest-240", 375), page: "import" });
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    save("240", { build: "a559d9e", scrollWidth: width, findings: found });
    expect(width, "document scrollWidth at a 375px viewport").toBeGreaterThan(375);
    expect(found.some((f) => f.severity === "defect" && /^The page scrolls sideways/.test(f.summary)), JSON.stringify(seen(found))).toBe(true);
  });

  test("#252: B flags the plan title and Plan check as unreachable when scrolled (parent of 6cbf6bf)", async ({ page, baseURL }) => {
    test.skip(WHICH !== "252");
    await stubBackends(page, baseURL!);
    const all: Record<string, string[]> = {};
    let hit = false;
    for (const width of [1280, 375] as const) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
      await openHeavy(page, await heavy1(), `local-e2e-heavy-${width}`);
      await page.waitForTimeout(1500);
      await scroll(page, "bottom");
      const found = await detectB(page, cell(`backtest-252-${width}`, width));
      all[String(width)] = seen(found);
      if (found.some((f) => f.severity === "defect" && /^(Plan title|Plan check) is not in the viewport/.test(f.summary))) hit = true;
    }
    save("252", { build: "6cbf6bf^", findings: all });
    expect(hit, JSON.stringify(all)).toBe(true);
  });
});
