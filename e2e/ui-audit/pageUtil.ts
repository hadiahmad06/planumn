import type { Page } from "@playwright/test";
import type { Cell, Finding, Kind } from "./types";

/**
 * Helpers shared by detectors A, B and E (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5).
 * Not a detector: it lives outside `detectors/`, which the cell runner scans.
 *
 * `installUtil(page)` defines `window.__au` in the page (idempotent, cheap): `describe` (a short CSS-ish name for an
 * element), `label` (its visible text or accessible name, trimmed), `box`, `visible`, and `chain` (the elements that can
 * clip `el`, following containing blocks the way the browser does). Page-side code cannot import, so it is one string.
 */
export const UTIL_SRC = String.raw`(() => {
  if (window.__au) return;
  const trunc = (s, n = 80) => { s = (s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  // Course codes and numbers vary per card; one description per kind of element keeps findings deduplicable.
  const generic = (s) => s.replace(/\b[A-Z]{2,5} ?\d{4}[A-Za-z]?\b/g, "<code>").replace(/\b(Fall|Spring|Summer) \d{4}\b/g, "<term>").replace(/\d+/g, "N");
  const label = (el) => trunc(el.getAttribute("aria-label") || el.innerText || el.textContent || el.getAttribute("title") || el.getAttribute("placeholder") || "");
  const describe = (el) => {
    if (!el || !el.tagName) return "";
    const tag = el.tagName.toLowerCase();
    const id = el.id && !/\d{3,}|[:«]/.test(el.id) ? "#" + el.id : "";
    const role = el.getAttribute("role");
    const aria = el.getAttribute("aria-label");
    const cls = (typeof el.className === "string" ? el.className : "").split(/\s+/).filter((c) => c && !/[\[\]:/()%]/.test(c)).slice(0, 3).map((c) => "." + c).join("");
    const extra = aria ? '[aria-label="' + trunc(generic(aria).replace(/(<code>, N cr,).*/, "$1"), 40) + '"]' : role ? '[role=' + role + ']' : "";
    return tag + id + cls + extra;
  };
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Ancestors whose overflow can clip el: follow the containing block (an absolute box skips non-positioned ancestors).
  const chain = (el) => {
    const out = [];
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const pos = getComputedStyle(cur).position;
      if (pos === "fixed") return out;
      let p = pos === "absolute" ? cur.offsetParent : cur.parentElement;
      if (!p) break;
      out.push(p);
      cur = p;
    }
    out.push(document.documentElement);
    return out;
  };
  window.__au = { trunc, generic, label, describe, box, visible, chain };
})()`;

export async function installUtil(page: Page) {
  await page.evaluate(UTIL_SRC);
}

/** The scroll position the runner has set (it writes `window.__audit`); defaults to the top. */
export async function auditState(page: Page): Promise<{ scroller: "page" | "rail"; pos: "top" | "middle" | "bottom" }> {
  return page.evaluate(() => (window as unknown as { __audit?: { scroller: "page" | "rail"; pos: "top" | "middle" | "bottom" } }).__audit ?? { scroller: "page", pos: "top" });
}

export type Raw = { summary: string; where?: Finding["where"]; severity?: Finding["severity"]; data?: Finding["data"] };

/** Turn what a page-side check returned into Findings for `kind`, stamped with the cell. */
export function toFindings(kind: Kind, cell: Cell, raw: Raw[]): Finding[] {
  return raw.map((r) => ({ kind, summary: r.summary, cell: cell.id, where: r.where ?? {}, severity: r.severity ?? "defect", data: r.data }));
}
