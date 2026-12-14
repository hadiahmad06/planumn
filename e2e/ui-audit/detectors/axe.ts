import { createRequire } from "node:module";
import type { Finding, Detector } from "../types";

/**
 * axe-core on a page (docs/agent/ui-audit-plan.md §5, the "+" row; Hadi's Claude, 2026-12-14): contrast, names, roles and
 * the rest of axe's default rules (WCAG 2.x A/AA and best practices), as `defect` findings with the rule, its impact and
 * the failing node in `data`. Deduplicated per rule + target within a page.
 *
 * axe-core is NOT a direct dependency of this repo: it is a transitive one (4.x, through another dev dependency), and is
 * injected from node_modules. If that dependency goes away, `require.resolve` throws and the detector fails loudly.
 */
const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve("axe-core/axe.min.js");

interface AxeNode {
  target: unknown[];
  html: string;
  failureSummary?: string;
}
interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  helpUrl: string;
  nodes: AxeNode[];
}

export const detector: Detector = async (page, cell) => {
  const loaded = await page.evaluate(() => "axe" in window);
  if (!loaded) await page.addScriptTag({ path: AXE_PATH });
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document, opts: object): Promise<{ violations: unknown[] }> } }).axe;
    const result = await axe.run(document, { resultTypes: ["violations"] });
    return result.violations as unknown as AxeViolation[];
  });
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const v of violations) {
    for (const node of v.nodes) {
      const target = node.target.map((t) => (Array.isArray(t) ? t.join(" ") : String(t))).join(" >> ");
      const key = `${v.id}|${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        kind: "axe",
        severity: "defect",
        summary: `axe ${v.id} (${v.impact ?? "n/a"}): ${v.help}`,
        cell: cell.id,
        where: { selector: target, text: node.html.replace(/\s+/g, " ").slice(0, 80) },
        data: { rule: v.id, impact: v.impact ?? "n/a", helpUrl: v.helpUrl, detail: (node.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 200) },
      });
    }
  }
  return findings;
};
