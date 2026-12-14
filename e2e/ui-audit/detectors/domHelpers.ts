import type { Page } from "@playwright/test";
import type { Finding, Where } from "../types";

/**
 * In-page helpers shared by the C, D and keyboard detectors (Hadi's Claude, 2026-12-14).
 * `installHelpers(page)` defines `window.__auditCD` once per document (idempotent): short CSS paths, visible text,
 * an approximate accessible name, and a visibility test that ignores sr-only and zero-size boxes. The source is a
 * plain string so it survives any TypeScript transform when serialised into the page.
 */
const HELPERS_SRC = `(() => {
  if (window.__auditCD) return;
  const trim = (s, n) => { s = (s || "").replace(/\\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, "\\\\$&"));
  const path = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 4 && n !== document.documentElement; n = n.parentElement) {
      let p = n.localName;
      if (n.id && !/^(:r|radix)/.test(n.id)) { parts.unshift(p + "#" + esc(n.id)); break; }
      const label = n.getAttribute("aria-label");
      if (label) p += '[aria-label="' + trim(label, 40).replace(/"/g, "'") + '"]';
      else if (n.getAttribute("role")) p += '[role=' + n.getAttribute("role") + ']';
      else if (typeof n.className === "string" && n.className.trim()) p += "." + n.className.trim().split(/\\s+/).filter((c) => /^[a-zA-Z_-][\\w-]*$/.test(c)).slice(0, 2).join(".");
      if (n.parentElement) { const same = Array.from(n.parentElement.children).filter((c) => c.localName === n.localName); if (same.length > 1) p += ":nth-of-type(" + (same.indexOf(n) + 1) + ")"; }
      parts.unshift(p);
    }
    return parts.join(" > ");
  };
  const name = (el) => {
    const label = el.getAttribute("aria-label");
    if (label) return trim(label, 80);
    const by = el.getAttribute("aria-labelledby");
    if (by) { const t = by.split(/\\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" "); if (t.trim()) return trim(t, 80); }
    return trim(el.innerText || el.textContent || el.getAttribute("title") || el.getAttribute("alt") || el.value || "", 80);
  };
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; };
  const visible = (el) => {
    if (!el.isConnected) return false;
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return !el.closest('[aria-hidden="true"],[inert]');
  };
  window.__auditCD = { trim, path, name, box, visible };
})()`;

export async function installHelpers(page: Page) {
  await page.evaluate(HELPERS_SRC);
}

/** What the in-page passes return before they become Findings. */
export interface Raw {
  summary: string;
  selector: string;
  text?: string;
  box?: Where["box"];
  data?: Record<string, number | string | boolean>;
}

export function toFinding(kind: Finding["kind"], severity: Finding["severity"], cellId: string, raw: Raw): Finding {
  return { kind, severity, summary: raw.summary, cell: cellId, where: { selector: raw.selector, text: raw.text, box: raw.box }, data: raw.data };
}
