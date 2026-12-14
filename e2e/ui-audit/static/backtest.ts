/**
 * UI audit F back-tests (docs/agent/ui-audit-plan.md §5): run the string scan and the rules (not the reader
 * verdicts, which were written at one commit) on the parents of the fixes for Hadi's reports.
 * Written by Hadi's Claude (Claude Code, Sonnet 5.5), 2026-12-14.
 *
 *   node --experimental-strip-types e2e/ui-audit/static/backtest.ts <workdir> [label:rule:sha ...]
 *
 * Defaults: #242 (`137511e`, the parent of its merge 0c30a40) must hit `dev-count-example`; #243 (`0c30a40`, the
 * parent of its merge a4101dc) must hit `term-label-prior`. Reads the old files with `git archive` into
 * <workdir>/<label>; nothing is built or checked out.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { review } from "./strings-review.ts";
import { scanRepo } from "./strings.ts";

// label:rule:sha[:clean]. With ":clean" the rule must NOT hit (the fix is in).
const DEFAULTS = ["242:dev-count-example:137511e", "243:term-label-prior:0c30a40", "242:dev-count-example:a7bcd09:clean", "243:term-label-prior:a7bcd09:clean"];

export function backtest(workdir: string, spec: string): { label: string; rule: string; rows: number; hits: string[]; clean: boolean; sha: string } {
  const [label, rule, sha, mode] = spec.split(":");
  const dir = path.join(workdir, `bt${label}-${sha}`);
  mkdirSync(dir, { recursive: true });
  const tar = execFileSync("git", ["archive", sha, "src/features", "src/app", "extension/src", "src/domain"], { maxBuffer: 1 << 28 });
  const x = spawnSync("tar", ["-x", "-C", dir], { input: tar });
  if (x.status !== 0) throw new Error("tar failed");
  const { rows } = scanRepo(dir);
  const hits = review(rows, [], undefined)
    .filter((r) => r.flags.includes(rule))
    .map((r) => `${r.row.file}:${r.row.line} ${r.row.text.slice(0, 90)}`);
  return { label, rule, rows: rows.length, hits, clean: mode === "clean", sha };
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const workdir = process.argv[2];
  if (!workdir) throw new Error("usage: backtest.ts <workdir> [label:rule:sha ...]");
  const specs = process.argv.length > 3 ? process.argv.slice(3) : DEFAULTS;
  let failed = false;
  for (const s of specs) {
    const r = backtest(workdir, s);
    const ok = r.clean ? r.hits.length === 0 : r.hits.length > 0;
    console.log(`#${r.label} @ ${r.sha}: ${r.rows} strings, rule ${r.rule}: ${r.hits.length} hit(s), expected ${r.clean ? "none" : "some"}: ${ok ? "ok" : "FAILED"}`);
    for (const h of r.hits.slice(0, 40)) console.log("  " + h);
    if (!ok) failed = true;
  }
  process.exitCode = failed ? 1 : 0;
}
