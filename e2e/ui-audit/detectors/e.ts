import type { Page } from "@playwright/test";
import { installUtil, toFindings, type Raw } from "../pageUtil";
import type { Cell, Detector, Finding } from "../types";

/**
 * Detector E (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5): affordance.
 *
 * Candidates (visible, in the viewport): `a[href]`, `button`, `summary`, form controls, the interactive roles (button, link,
 * tab, menuitem, checkbox, radio, switch, option), anything with `cursor: pointer`, anything with a React `onClick` prop
 * (React attaches its listeners at the root, so DOMDebugger sees none on the element: its props are read off the fiber
 * instead), and, through CDP `DOMDebugger.getEventListeners`, a sample of the other elements with a native `click` listener.
 * Per candidate:
 * 1. Size: the box that actually takes the click (probed with elementFromPoint, so a pseudo-element hit area counts) is at
 *    least 24px (44px on touch cells) on its shorter side. Inline links inside running text are exempt.
 * 2. Hit area: the centre and four edge midpoints of the drawn box hit the element (or its label). Points covered by sticky or
 *    fixed chrome (a header scrolled over it) are ignored; an element covered everywhere is not reported here (B's job).
 * 3. Feedback: one candidate per kind of element (tag, classes, size) changes computed style on hover or on keyboard focus.
 *    Touch cells have no hover, so they skip this check.
 * Also reported: `cursor: pointer` on something that is not interactive (and no ancestor handles clicks), and (as a candidate
 * for judgement) an element with a click handler that does not show a pointer cursor.
 */
interface Cand {
  i: number;
  desc: string;
  text: string;
  sig: string;
  native: boolean;
  box: { x: number; y: number; width: number; height: number };
  hit: { x: number; y: number } | null;
  eff: { w: number; h: number } | null;
  covered: number;
  considered: number;
  coveredBy: string;
  react: boolean;
  cursor: string;
  suspect: boolean;
  input: boolean;
}
interface Collected {
  cands: Cand[];
  pool: number;
}

const COLLECT = `(touch) => {
  const au = window.__au;
  const thr = touch ? 44 : 24;
  const vw = window.innerWidth, vh = window.innerHeight;
  const nativeSel = 'a[href],button,summary,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=checkbox],[role=radio],[role=switch],[role=option],label[for]';
  document.querySelectorAll("[data-au-e],[data-au-p]").forEach((e) => { e.removeAttribute("data-au-e"); e.removeAttribute("data-au-p"); });
  const reactProps = (el) => { for (const k in el) if (k.startsWith("__reactProps$")) return el[k]; return null; };
  const hasClick = (el) => { const p = reactProps(el); return !!(p && (p.onClick || p.onDoubleClick)); };
  const fixedOrSticky = (el) => { for (let a = el; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === "fixed" || p === "sticky") return true; } return false; };
  const related = (el, lab, hit) => !!hit && (el.contains(hit) || (lab && lab.contains(hit)));
  const out = [];
  let pool = 0;
  const seenSig = new Set();
  for (const el of document.body.querySelectorAll("*")) {
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== "svg") continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility !== "visible" || cs.pointerEvents === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    if (el.closest("[aria-hidden=true],[inert]")) continue;
    const native = el.matches(nativeSel);
    const parent = el.parentElement;
    const insideNative = !native && !!parent && !!parent.closest(nativeSel);
    if (insideNative) continue;
    const cp = cs.cursor === "pointer";
    const parentCp = parent ? getComputedStyle(parent).cursor === "pointer" : false;
    const react = hasClick(el);
    const area = r.width * r.height;
    if (!(native || react || (cp && !parentCp))) {
      if (!cp && area >= 150 && area < vw * vh * 0.4 && pool < 120) el.setAttribute("data-au-p", String(pool++));
      continue;
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;
    const input = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|button|submit|reset)$/.test(el.type || "");
    const lab = el.closest("label") || (el.labels && el.labels[0]) || null;
    const inlineText = cs.display === "inline" && el.tagName === "A" && parent && [...parent.childNodes].some((n) => n.nodeType === 3 && (n.textContent || "").trim());
    // Size by probing: the bounding box of the points that hit the element (or its label).
    let eff = null;
    const small = Math.min(r.width, r.height) < thr;
    if (small && !inlineText && (native || react || cp)) {
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      const pad = 14;
      for (let y = Math.max(0, r.top - pad); y <= Math.min(vh - 1, r.bottom + pad); y += 2)
        for (let x = Math.max(0, r.left - pad); x <= Math.min(vw - 1, r.right + pad); x += 2)
          if (related(el, lab, document.elementFromPoint(x, y))) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      eff = x1 < 0 ? { w: 0, h: 0 } : { w: x1 - x0 + 2, h: y1 - y0 + 2 };
    }
    // Hit area: centre and edge midpoints.
    const ins = Math.min(2, r.width / 4, r.height / 4);
    const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + ins, r.top + r.height / 2], [r.right - ins, r.top + r.height / 2], [r.left + r.width / 2, r.top + ins], [r.left + r.width / 2, r.bottom - ins]];
    let covered = 0, considered = 0, coveredBy = "", hitPt = null;
    for (const [x, y] of pts) {
      if (x < 1 || y < 1 || x > vw - 1 || y > vh - 1) continue;
      const hit = document.elementFromPoint(x, y);
      if (related(el, lab, hit)) { considered++; if (!hitPt) hitPt = { x, y }; continue; }
      if (hit && fixedOrSticky(hit)) continue;
      considered++; covered++; coveredBy = hit ? au.describe(hit) : "nothing at " + Math.round(x) + "," + Math.round(y) + " in " + vw + "x" + vh;
    }
    if (cs.display === "inline") { covered = 0; }
    const sig = au.describe(el) + ":" + Math.round(r.width / 8) + "x" + Math.round(r.height / 8);
    const mark = out.length;
    el.setAttribute("data-au-e", String(mark));
    out.push({
      i: mark, desc: au.describe(el), text: au.label(el), sig, native: native || /^(button|link|tab|menuitem|checkbox|radio|switch|option)$/.test(el.getAttribute("role") || ""),
      box: au.box(el), hit: hitPt, eff, covered, considered, coveredBy, react, cursor: cs.cursor, input,
      suspect: !native && !react && cp && !parentCp,
    });
    seenSig.add(sig);
  }
  return { cands: out, pool };
}`;

const STYLE_PROPS = ["color", "backgroundColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "boxShadow", "textDecorationLine", "textDecorationColor", "opacity", "transform", "outlineStyle", "outlineColor", "outlineWidth", "filter", "fill", "stroke"];
const SNAP = `(i) => {
  const el = document.querySelector('[data-au-e="' + i + '"]');
  if (!el) return null;
  const props = ${JSON.stringify(STYLE_PROPS)};
  const nodes = [el, ...[...el.querySelectorAll("*")].slice(0, 12)];
  if (el.parentElement) nodes.push(el.parentElement);
  return nodes.map((n) => { const s = getComputedStyle(n); return props.map((p) => s[p]).join("|"); }).join("||");
}`;

export const detect: Detector = async (page: Page, cell: Cell): Promise<Finding[]> => {
  await installUtil(page);
  const raw: Raw[] = [];
  const touch = cell.touch;
  const thr = touch ? 44 : 24;
  const { cands } = (await page.evaluate(`(${COLLECT})(${touch})`)) as Collected;

  for (const c of cands) {
    const where = { selector: c.desc, text: c.text, box: c.box };
    if (c.eff && !c.input && Math.min(c.eff.w, c.eff.h) < thr)
      raw.push({ summary: `Click target ${c.desc} is under ${thr}px on its short side`, where, data: { drawn: `${c.box.width}x${c.box.height}`, hitArea: `${c.eff.w}x${c.eff.h}`, minimum: thr } });
    if (c.covered > 0 && c.considered > c.covered)
      raw.push({ summary: `Hit area of ${c.desc} does not cover what it draws (covered by ${c.coveredBy})`, where, data: { coveredPoints: c.covered, testedPoints: c.considered } });
  }

  // Feedback on hover or focus: one per kind of element.
  if (!touch) {
    const bySig = new Map<string, Cand>();
    for (const c of cands) if (!c.input && c.hit && !bySig.has(c.sig)) bySig.set(c.sig, c);
    const sample = [...bySig.values()].slice(0, 45);
    const style = await page.addStyleTag({ content: "*,*::before,*::after{transition:none !important;animation:none !important}" });
    try {
      await page.keyboard.press("Shift"); // keyboard modality, so programmatic focus shows :focus-visible
      for (const c of sample) {
        await page.mouse.move(1, 1);
        const before = await page.evaluate(`(${SNAP})(${c.i})`);
        if (before === null) continue;
        await page.mouse.move(c.hit!.x, c.hit!.y);
        const hovered = await page.evaluate(`(${SNAP})(${c.i})`);
        await page.mouse.move(1, 1);
        let changed = hovered !== before;
        if (!changed) {
          await page.evaluate(`document.querySelector('[data-au-e="${c.i}"]')?.focus({ preventScroll: true })`);
          changed = (await page.evaluate(`(${SNAP})(${c.i})`)) !== before;
          await page.evaluate(`document.activeElement instanceof HTMLElement && document.activeElement.blur()`);
        }
        if (!changed) raw.push({ summary: `${c.desc} looks clickable but has no hover or focus style change`, where: { selector: c.desc, text: c.text, box: c.box } });
      }
    } finally {
      await style.evaluate((e) => (e as HTMLElement).remove()).catch(() => undefined);
    }
  }

  // Cursor: pointer on something that is not interactive, and handlers without a pointer.
  const cdp = await page.context().newCDPSession(page);
  try {
    const listenersOf = async (expression: string): Promise<boolean[]> => {
      const arr = await cdp.send("Runtime.evaluate", { expression });
      if (!arr.result.objectId) return [];
      const props = await cdp.send("Runtime.getProperties", { objectId: arr.result.objectId, ownProperties: true });
      const out: boolean[] = [];
      for (const p of props.result) {
        if (!/^\d+$/.test(p.name) || !p.value?.objectId) continue;
        const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: p.value.objectId });
        out.push(listeners.some((l) => l.type === "click" || l.type === "dblclick"));
      }
      return out;
    };
    for (const c of cands.filter((x) => x.suspect)) {
      // The element and up to 6 ancestors: any click listener (or React onClick above it) makes it interactive.
      const chain = await listenersOf(`(() => { const out = []; let e = document.querySelector('[data-au-e="${c.i}"]'); for (let n = 0; e && e !== document.body && n < 7; n++, e = e.parentElement) out.push(e); return out; })()`);
      const reactAbove = await page.evaluate(`(() => { let e = document.querySelector('[data-au-e="${c.i}"]'); for (; e && e !== document.body; e = e.parentElement) { for (const k in e) if (k.startsWith("__reactProps$") && (e[k].onClick || e[k].onDoubleClick)) return true; if (e.matches('a[href],button,label,summary,[role]')) return true; } return false; })()`);
      if (!chain.some(Boolean) && !reactAbove)
        raw.push({ summary: `${c.desc} shows a pointer cursor but is not interactive`, where: { selector: c.desc, text: c.text, box: c.box } });
    }
    for (const c of cands.filter((x) => !x.native && x.react && !/^(pointer|grab|grabbing|text)$/.test(x.cursor)))
      raw.push({ summary: `${c.desc} has a click handler but no pointer cursor (${c.cursor})`, severity: "candidate", where: { selector: c.desc, text: c.text, box: c.box }, data: { cursor: c.cursor } });
    // Native click listeners on other elements (not React: its handlers sit at the root).
    const pool = await listenersOf(`[...document.querySelectorAll("[data-au-p]")]`);
    const marked = (await page.evaluate(`[...document.querySelectorAll("[data-au-p]")].map((e) => [window.__au.describe(e), window.__au.label(e), getComputedStyle(e).cursor, window.__au.box(e)])`)) as [string, string, string, Cand["box"]][];
    pool.forEach((has, k) => {
      const m = marked[k];
      if (has && m && !/^(pointer|grab|grabbing|text)$/.test(m[2]))
        raw.push({ summary: `${m[0]} has a click listener but no pointer cursor (${m[2]})`, severity: "candidate", where: { selector: m[0], text: m[1], box: m[3] }, data: { cursor: m[2] } });
    });
  } finally {
    await cdp.detach().catch(() => undefined);
  }
  return toFindings("E", cell, raw);
};
export default detect;
