import type { Page } from "@playwright/test";
import { installUtil, toFindings, type Raw } from "../pageUtil";
import type { Cell, Detector, Finding } from "../types";

/**
 * Detector A (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §5): escaping and overflow.
 *
 * 1. The document scrolls sideways (`scrollWidth > innerWidth`), or any scroll container (`overflow: auto|scroll`) does
 *    (a candidate there: a table may scroll on purpose). The culprit is the element whose box ends furthest out among the
 *    elements that count toward that scroller's overflow.
 * 2. A scroller scrolls past its last content: its scrollHeight exceeds the bottom of the last painted element (plus that
 *    element's margin and the scroller's own bottom padding and border) by more than 16px. Painted = visible text, a
 *    background, a border, or a replaced element; visually hidden boxes (sr-only, 1px) do not count, which is how an escaped
 *    sr-only label shows up (#223, #242). The culprit is the element, hidden or not, whose box ends furthest out.
 * 3. An `position: absolute` element whose containing block lies outside its nearest ancestor with non-visible overflow
 *    (the #223 shape): that ancestor neither clips it nor positions it. A defect when it sits outside the ancestor's box
 *    now, a candidate when it is inside it. `position: fixed` is skipped.
 *
 * Which elements count toward a scroller: those with the scroller in their containing-block chain and no clipping
 * ancestor (non-visible overflow) between them and it.
 */
type Result = Raw[];

async function run(page: Page): Promise<Result> {
  await installUtil(page);
  return page.evaluate(() => {
    const au = (window as unknown as { __au: Record<string, (...a: never[]) => unknown> }).__au as unknown as {
      describe: (el: Element) => string;
      label: (el: Element) => string;
      box: (el: Element) => { x: number; y: number; width: number; height: number };
      chain: (el: Element) => Element[];
    };
    const out: { summary: string; severity?: "defect" | "candidate"; where?: Record<string, unknown>; data?: Record<string, number | string | boolean> }[] = [];
    const root = document.documentElement;
    const all = [...document.querySelectorAll("body, body *")].filter((e) => !/^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/.test(e.tagName));
    const style = new Map<Element, CSSStyleDeclaration>();
    const cs = (e: Element) => {
      let s = style.get(e);
      if (!s) style.set(e, (s = getComputedStyle(e)));
      return s;
    };
    const clips = (e: Element) => {
      const s = cs(e);
      return s.overflowX !== "visible" || s.overflowY !== "visible";
    };
    const inViewportish = (e: Element) => cs(e).display !== "none" && cs(e).visibility !== "hidden";
    const hiddenBox = (e: Element, r: DOMRect) => {
      const s = cs(e);
      if (r.width < 2 || r.height < 2) return true;
      if (/rect\(\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\s*\)/.test(s.clip) || s.clipPath === "inset(50%)") return true;
      return s.opacity === "0";
    };
    const painted = (e: Element, r: DOMRect) => {
      if (hiddenBox(e, r)) return false;
      const s = cs(e);
      if (/^(IMG|SVG|CANVAS|VIDEO|INPUT|TEXTAREA|SELECT|BUTTON|HR|IFRAME)$/i.test(e.tagName)) return true;
      const bg = s.backgroundColor;
      if (bg && !/rgba?\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)|transparent/.test(bg)) return true;
      if (s.backgroundImage !== "none") return true;
      for (const side of ["Top", "Right", "Bottom", "Left"] as const) if (parseFloat(s[`border${side}Width` as "borderTopWidth"]) > 0 && s[`border${side}Style` as "borderTopStyle"] !== "none") return true;
      return [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0);
    };
    // Elements that count toward `scroller`'s scrollable overflow.
    const chains = new Map<Element, Element[]>();
    const counts = (e: Element, scroller: Element) => {
      let ch = chains.get(e);
      if (!ch) chains.set(e, (ch = au.chain(e)));
      const i = ch.indexOf(scroller);
      if (i < 0) return false;
      for (let k = 0; k < i; k++) if (clips(ch[k])) return false;
      return true;
    };

    // Scrollers.
    const scrollers: Element[] = [root];
    for (const e of all) {
      const s = cs(e);
      if ((s.overflowY === "auto" || s.overflowY === "scroll" || s.overflowX === "auto" || s.overflowX === "scroll") && e !== document.body) scrollers.push(e);
    }
    for (const sc of scrollers) {
      const isDoc = sc === root;
      const sr = isDoc ? { top: 0, left: 0, right: root.clientWidth, bottom: root.clientHeight } : sc.getBoundingClientRect();
      const scrollTop = isDoc ? window.scrollY : (sc as HTMLElement).scrollTop;
      const scrollLeft = isDoc ? window.scrollX : (sc as HTMLElement).scrollLeft;
      const contrib = all.filter((e) => e !== sc && inViewportish(e) && cs(e).position !== "fixed" && counts(e, sc));
      const name = isDoc ? "The page" : `Scroll area ${au.describe(sc)}`;
      // 1. horizontal
      const overW = isDoc ? root.scrollWidth - window.innerWidth : (sc as HTMLElement).scrollWidth - (sc as HTMLElement).clientWidth;
      if (overW > 1 && (isDoc || ["auto", "scroll"].includes(cs(sc).overflowX))) {
        let far: Element | null = null;
        let farRight = -Infinity;
        for (const e of contrib) {
          const r = e.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.right > farRight) [far, farRight] = [e, r.right];
        }
        const pageW = isDoc ? window.innerWidth : sr.right - sr.left;
        out.push({
          summary: `${name} scrolls sideways${far ? `; the element ending furthest out is ${au.describe(far)}` : ""}`,
          severity: isDoc ? "defect" : "candidate",
          where: far ? { selector: au.describe(far), text: au.label(far), box: au.box(far) } : { selector: au.describe(sc) },
          data: { overflowPx: Math.round(overW), contentWidth: Math.round(pageW + overW), viewportWidth: Math.round(pageW) },
        });
      }
      // 2. past the last content (vertical)
      const overH = isDoc ? root.scrollHeight - root.clientHeight : (sc as HTMLElement).scrollHeight - (sc as HTMLElement).clientHeight;
      if (overH > 1) {
        let contentBottom = -Infinity;
        let far: Element | null = null;
        let farBottom = -Infinity;
        for (const e of contrib) {
          const r = e.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const bottom = r.bottom + scrollTop - (isDoc ? 0 : sr.top);
          if (bottom > farBottom) [far, farBottom] = [e, bottom];
          if (painted(e, r)) contentBottom = Math.max(contentBottom, bottom + Math.max(0, parseFloat(cs(e).marginBottom) || 0));
        }
        const scrollH = isDoc ? root.scrollHeight : (sc as HTMLElement).scrollHeight;
        const s = cs(sc);
        const pad = isDoc ? (parseFloat(cs(document.body).paddingBottom) || 0) + (parseFloat(cs(document.body).marginBottom) || 0) + (parseFloat(s.paddingBottom) || 0) : (parseFloat(s.paddingBottom) || 0) + (parseFloat(s.borderBottomWidth) || 0);
        const extra = scrollH - (contentBottom + pad);
        if (contentBottom > -Infinity && extra > 16) {
          out.push({
            summary: `${name} scrolls past its last content${far ? `; the element ending furthest out is ${au.describe(far)}` : ""}`,
            where: far ? { selector: au.describe(far), text: au.label(far), box: au.box(far) } : { selector: au.describe(sc) },
            data: { pastEndPx: Math.round(extra), scrollHeight: scrollH, lastContentBottom: Math.round(contentBottom + pad) },
          });
        }
      }
      void scrollLeft;
    }

    // 3. absolutely positioned elements whose containing block is outside their clipping ancestor
    let reported = 0;
    for (const e of all) {
      if (reported >= 30) break;
      const s = cs(e);
      if (s.position !== "absolute" || s.display === "none") continue;
      let a: Element | null = e.parentElement;
      while (a && a !== document.body && !clips(a)) a = a.parentElement;
      if (!a || a === document.body || a === root) continue;
      const cb = (e as HTMLElement).offsetParent;
      // Clipped and positioned by `a` when its containing block is `a` or inside it.
      if (cb && (cb === a || a.contains(cb))) continue;
      const r = e.getBoundingClientRect();
      const ar = a.getBoundingClientRect();
      const outside = r.bottom > ar.bottom + 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.left < ar.left - 1;
      // A box that is not painted at all (display none ancestors) has no size; skip those.
      if (r.width === 0 && r.height === 0) continue;
      out.push({
        summary: `Absolutely positioned ${au.describe(e)} is not clipped or positioned by its ancestor ${au.describe(a)} (its containing block ${cb ? au.describe(cb) : "the page"} lies outside it)`,
        severity: outside ? "defect" : "candidate",
        where: { selector: au.describe(e), text: au.label(e), box: au.box(e) },
        data: { outsideAncestor: outside, ancestor: au.describe(a), containingBlock: cb ? au.describe(cb) : "initial" },
      });
      reported++;
    }
    return out;
  }) as Promise<Result>;
}

export const detect: Detector = async (page: Page, cell: Cell): Promise<Finding[]> => toFindings("A", cell, await run(page));
export default detect;
