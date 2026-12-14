import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCells, type AuditCell } from "./cells";
import type { Finding } from "./types";

/**
 * Merges the per-cell results the runner wrote to `out/cells/<id>.json` into `out/findings.json` and `out/summary.md`
 * (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5, §7). Run by the global teardown after a run, or by
 * `E2E_AUDIT_AGGREGATE_ONLY=1 ... --project=ui-audit aggregate.spec.ts`.
 */
export const OUT = join(process.cwd(), "e2e", "ui-audit", "out");

export interface CellResult {
  cell: AuditCell;
  status: "ran" | "skipped";
  reason?: string;
  notes: string[];
  errors: string[];
  findings: Finding[];
  shots: string[];
  ms: number;
  detectors: string[];
  media?: Record<string, boolean>;
}

/** One row per kind of element: aria-labels carry course titles and program names, so keep only their first words. */
const normalize = (summary: string) => summary.replace(/\[aria-label="([^"]*)"\]/g, (_, label: string) => (label.length > 26 ? `[aria-label="${label.slice(0, 26).replace(/…$/, "")}…"]` : `[aria-label="${label}"]`));

const SEVERITY = { defect: 0, candidate: 1 } as const;

export function aggregate(): { findings: number; cells: number; summary: string } | null {
  const dir = join(OUT, "cells");
  if (!existsSync(dir)) return null;
  const results = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as CellResult);
  if (results.length === 0) return null;
  const plan = buildCells();
  const ran = results.filter((r) => r.status === "ran");
  const skipped = results.filter((r) => r.status === "skipped");
  const findings = ran.flatMap((r) => r.findings);
  const kinds = [...new Set(findings.map((f) => f.kind))].sort();

  const lines: string[] = [];
  lines.push("# UI audit run (detectors A, B, E and whichever others were present)", "");
  lines.push(`Author: Hadi's Claude. Seed: ${plan.seed}.`);
  lines.push(`Cells: ${plan.cells.length} planned (${plan.edge} edge + ${plan.pairwise} pairwise; ${plan.pairsCovered} of ${plan.pairsRequired} axis-value pairs covered). Ran: ${ran.length}. Skipped: ${skipped.length}.`);
  lines.push(`Screenshot sample (10% of pairwise, seeded): ${plan.screenshotSample.join(", ") || "none"}.`);
  const detectors = [...new Set(ran.flatMap((r) => r.detectors))].sort();
  lines.push(`Detectors run: ${detectors.join(", ")}. Total time in cells: ${Math.round(ran.reduce((n, r) => n + r.ms, 0) / 1000)}s.`, "");

  lines.push("## Counts", "", "| Kind | Findings | Distinct summaries | Defects | Candidates |", "|---|---|---|---|---|");
  for (const k of kinds) {
    const fs = findings.filter((f) => f.kind === k);
    lines.push(`| ${k} | ${fs.length} | ${new Set(fs.map((f) => normalize(f.summary))).size} | ${fs.filter((f) => f.severity === "defect").length} | ${fs.filter((f) => f.severity === "candidate").length} |`);
  }
  lines.push("");

  const errors = ran.flatMap((r) => r.errors.map((e) => `${r.cell.id}: ${e}`));
  if (skipped.length) {
    lines.push("## Skipped cells", "");
    const byReason = new Map<string, string[]>();
    for (const r of skipped) byReason.set(r.reason ?? "?", [...(byReason.get(r.reason ?? "?") ?? []), r.cell.id]);
    for (const [reason, ids] of byReason) lines.push(`- ${reason}: ${ids.length} cells (${ids.slice(0, 6).join(", ")}${ids.length > 6 ? ", …" : ""})`);
    lines.push("");
  }
  if (errors.length) {
    lines.push("## Detector or cell errors", "");
    for (const e of errors.slice(0, 40)) lines.push(`- ${e}`);
    if (errors.length > 40) lines.push(`- … ${errors.length - 40} more`);
    lines.push("");
  }
  const notes = ran.flatMap((r) => r.notes.map((n) => `${r.cell.id}: ${n}`));
  if (notes.length) {
    lines.push("## Notes", "");
    for (const n of notes.slice(0, 30)) lines.push(`- ${n}`);
    lines.push("");
  }

  for (const k of kinds) {
    const fs = findings.filter((f) => f.kind === k);
    const groups = new Map<string, Finding[]>();
    for (const f of fs) groups.set(normalize(f.summary), [...(groups.get(normalize(f.summary)) ?? []), f]);
    const sorted = [...groups.entries()].sort((a, b) => {
      const sa = Math.min(...a[1].map((f) => SEVERITY[f.severity]));
      const sb = Math.min(...b[1].map((f) => SEVERITY[f.severity]));
      return sa - sb || new Set(b[1].map((f) => f.cell)).size - new Set(a[1].map((f) => f.cell)).size;
    });
    lines.push(`## Kind ${k}: ${fs.length} findings, ${groups.size} distinct`, "");
    for (const [summary, group] of sorted) {
      const cells = [...new Set(group.map((f) => f.cell))];
      const positions = [...new Set(group.map((f) => f.where.scroll).filter(Boolean))].join("/");
      const sev = group.some((f) => f.severity === "defect") ? "defect" : "candidate";
      const ex = group[0];
      lines.push(`- **${summary}** [${sev}] in ${cells.length} cell${cells.length === 1 ? "" : "s"}${positions ? ` (seen at ${positions})` : ""}`);
      lines.push(`  - cells: ${cells.slice(0, 10).join(", ")}${cells.length > 10 ? `, … (+${cells.length - 10})` : ""}`);
      const bits = [ex.where.text ? `text "${ex.where.text}"` : "", ex.data ? Object.entries(ex.data).slice(0, 5).map(([a, b]) => `${a}=${b}`).join(", ") : ""].filter(Boolean);
      if (bits.length) lines.push(`  - e.g. ${bits.join("; ")}`);
    }
    lines.push("");
  }

  mkdirSync(OUT, { recursive: true });
  const summary = lines.join("\n");
  writeFileSync(join(OUT, "summary.md"), summary);
  writeFileSync(
    join(OUT, "findings.json"),
    JSON.stringify({ seed: plan.seed, generatedAt: new Date().toISOString(), cellsPlanned: plan.cells.length, edge: plan.edge, pairwise: plan.pairwise, pairsCovered: plan.pairsCovered, pairsRequired: plan.pairsRequired, ran: ran.length, skipped: skipped.map((s) => ({ id: s.cell.id, reason: s.reason })), errors, findings }, null, 1),
  );
  return { findings: findings.length, cells: ran.length, summary };
}
