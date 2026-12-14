import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detector as axe } from "./detectors/axe";
import { detector as c } from "./detectors/c";
import { detector as d } from "./detectors/d";
import { detector as keyboard } from "./detectors/keyboard";
import { heavy1, openHeavy, seedDisplaySettings, test } from "./fixtures";
import type { Cell, Detector, Finding, Layout, Theme, Width } from "./types";

/**
 * Minimal harness for the C, D, axe and keyboard detectors (Hadi's Claude, 2026-12-14). Opens heavy fixture 1 in 8 cells
 * (dark/light x years/seasons x 375/1280 px) and runs the four detectors in each. The cell runner (`cells.ts`,
 * `run.spec.ts`) supersedes this; it exists so the detectors can be run and back-tested on their own.
 *
 * Skipped unless `AUDIT_HARNESS=1`, so the canary run stays quick. `AUDIT_LABEL` names the output
 * (`e2e/ui-audit/out/<label>/`): one JSON per cell, then `summary.md` with counts by kind and the top deduplicated items.
 * `AUDIT_CELLS` (a regular expression on the cell id, e.g. `seasons-1280`) runs a subset. Serial on purpose: the summary test reads what the cell tests collected, so run it with the default one worker per file.
 */
const LABEL = process.env.AUDIT_LABEL ?? "current";
const OUT = join(process.cwd(), "e2e", "ui-audit", "out", LABEL);
const THEME_KEY = "planumn:theme:v1";

const SIZES: Record<number, { width: Width; height: number }> = { 375: { width: 375, height: 667 }, 1280: { width: 1280, height: 800 } };
const DETECTORS: [string, Detector][] = [["C", c], ["D", d], ["axe", axe], ["keyboard", keyboard]];

function makeCell(theme: Theme, layout: Layout, width: 375 | 1280): Cell {
  return {
    id: `heavy1-${theme}-${layout}-${width}`,
    page: "editor",
    plan: "heavy1",
    theme,
    width,
    layout,
    hideSummers: false,
    hidePastYears: false,
    hideCompleted: false,
    who: "signed-out",
    touch: false,
    reducedMotion: false,
    zoom200: false,
    forcedColors: false,
  };
}

const wanted = process.env.AUDIT_CELLS ? new RegExp(process.env.AUDIT_CELLS) : null;
const cells = (["dark", "light"] as const).flatMap((theme) => (["years", "seasons"] as const).flatMap((layout) => ([375, 1280] as const).map((width) => makeCell(theme, layout, width)))).filter((cell) => !wanted || wanted.test(cell.id));
const collected: { cell: string; findings: Finding[]; errors: string[]; timings: Record<string, number> }[] = [];

test.describe.configure({ mode: "serial" });
test.skip(process.env.AUDIT_HARNESS !== "1", "set AUDIT_HARNESS=1 to run the detector harness");
test.setTimeout(240_000);

for (const cell of cells) {
  test(`detectors on ${cell.id}`, async ({ stubbed: page }) => {
    const fx = await heavy1();
    const size = SIZES[cell.width];
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.addInitScript(([key, theme]) => {
      try {
        if (!sessionStorage.getItem("e2e:theme")) {
          localStorage.setItem(key, theme);
          sessionStorage.setItem("e2e:theme", "1");
        }
      } catch {
        /* opaque origin */
      }
    }, [THEME_KEY, cell.theme]);
    await seedDisplaySettings(page, { ...fx.display, layout: cell.layout }); // before openHeavy's own call, which then skips
    await openHeavy(page, fx);
    await page.getByRole("region", { name: "Prior credit (AP, IB, transfer)", exact: true }).waitFor();
    await page.waitForTimeout(2500); // requirement counts, course cards and Lib Ed designations load from the stubs
    const entry = { cell: cell.id, findings: [] as Finding[], errors: [] as string[], timings: {} as Record<string, number> };
    for (const [name, run] of DETECTORS) {
      const t = Date.now();
      try {
        entry.findings.push(...(await run(page, cell)));
      } catch (error) {
        entry.errors.push(`${name}: ${String(error).split("\n")[0]}`);
      }
      entry.timings[name] = Date.now() - t;
    }
    collected.push(entry);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `${cell.id}.json`), JSON.stringify(entry, null, 1));
    await page.screenshot({ path: join(OUT, `${cell.id}.png`), fullPage: false }).catch(() => undefined);
  });
}

test("summary", async () => {
  const all = collected.flatMap((e) => e.findings);
  const issueOf = (f: Finding) => String(f.data?.rule ?? f.data?.issue ?? "");
  const lines: string[] = [`# Detector harness: ${LABEL}`, "", `${collected.length} cells (${collected.map((e) => e.cell.replace("heavy1-", "")).join(", ")}).`, ""];
  if (collected.some((e) => e.errors.length)) lines.push("Errors:", ...collected.flatMap((e) => e.errors.map((m) => `- ${e.cell}: ${m}`)), "");
  lines.push("## Findings by kind (sum over cells, then distinct after dedupe across cells)", "", "| Kind | Raw | Distinct | Severity |", "|---|---|---|---|");
  const key = (f: Finding) => `${f.kind}|${issueOf(f)}|${(f.where.selector ?? "").replace(/:nth-of-type\(\d+\)/g, "").replace(/\d+/g, "#")}|${f.summary.replace(/\(x\d+ like it\)/, "").replace(/\d+/g, "#")}`;
  const groups = new Map<string, { f: Finding; cells: Set<string>; n: number }>();
  for (const f of all) {
    const g = groups.get(key(f)) ?? { f, cells: new Set<string>(), n: 0 };
    g.cells.add(f.cell);
    g.n += Number(f.data?.count ?? 1);
    groups.set(key(f), g);
  }
  for (const kind of ["C", "D", "axe", "keyboard"] as const) {
    const raw = all.filter((f) => f.kind === kind).length;
    const distinct = Array.from(groups.values()).filter((g) => g.f.kind === kind).length;
    lines.push(`| ${kind} | ${raw} | ${distinct} | ${kind === "C" || kind === "D" ? "candidate" : "defect"} |`);
  }
  for (const kind of ["C", "D", "axe", "keyboard"] as const) {
    const rows = Array.from(groups.values()).filter((g) => g.f.kind === kind).sort((a, b) => b.cells.size - a.cells.size || b.n - a.n);
    lines.push("", `## ${kind}: top items`, "");
    if (!rows.length) lines.push("None.");
    for (const g of rows.slice(0, 15)) lines.push(`- ${g.f.summary.replace(/\|/g, "/")} [${[...g.cells].map((x) => x.replace("heavy1-", "")).join(", ")}] \`${g.f.where.selector ?? ""}\``);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "summary.md"), lines.join("\n") + "\n");
  writeFileSync(join(OUT, "all.json"), JSON.stringify(all, null, 1));
});
