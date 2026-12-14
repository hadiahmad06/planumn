import type { Detector } from "../types";
import { installHelpers, toFinding } from "./domHelpers";

/**
 * Detector D, no way to reduce (docs/agent/ui-audit-plan.md §5; Hadi's Claude, 2026-12-14). CANDIDATES: lists and regions
 * taller than 1.5 viewports with no collapse, hide, filter, search, sort or paging control within or adjacent.
 *
 * Candidates: ul, ol, table, details, nav, section, aside and elements with a list/grid/table/region/tree/feed role,
 * measured by their own box (a region that scrolls inside a fixed height is as tall as it looks). `main` and `body` are
 * skipped: they are the page. A control is "within" when it is inside the element; "adjacent" when it sits in a previous or
 * next sibling, or in a direct child of the parent or grandparent, down two levels (a toolbar or heading row beside the
 * list). A control is a summary, an element with aria-expanded or aria-controls, a search or filter field, a select or
 * combobox, a tablist, or a button or link whose text says collapse, expand, hide, show, filter, more, less, page, next,
 * previous, search, sort, load, clear or all.
 *
 * Only the outermost element that lacks a control is reported when candidates nest. Run it at the heavy fixtures;
 * elsewhere few regions are tall enough to matter.
 */
export const detector: Detector = async (page, cell) => {
  await installHelpers(page);
  const raws = await page.evaluate(() => {
    const H = (window as unknown as { __auditCD: { trim(s: string, n: number): string; path(e: Element): string; box(e: Element): { x: number; y: number; width: number; height: number }; visible(e: Element): boolean } }).__auditCD;
    const vh = window.innerHeight;
    const CONTROL = "summary,[aria-expanded],[aria-controls],input[type=search],[role=searchbox],[role=combobox],select,[role=tablist],[aria-label*=filter i],[aria-label*=search i],[aria-label*=page i]";
    const WORDS = /\b(collapse|expand|hide|show|filter|more|less|pages?|next|previous|prev|search|sort|load|clear)\b|\ball\b/i;
    const isControl = (el: Element) => {
      if (el.matches(CONTROL)) return true;
      if (!el.matches("button,a[href],[role=button],[role=link],[role=menuitem],label")) return false;
      const t = ((el as HTMLElement).innerText || "") + " " + (el.getAttribute("aria-label") || "");
      return WORDS.test(t);
    };
    const hasControlIn = (root: Element, skip?: Element) => Array.from(root.querySelectorAll("*")).some((c) => (!skip || !skip.contains(c)) && c !== root && H.visible(c) && isControl(c)) || (root !== skip && isControl(root) && H.visible(root));
    /** Direct children of `parent` other than `skip`, and their children: the toolbar or heading row beside a list. */
    const hasControlNear = (el: Element) => {
      for (const sib of [el.previousElementSibling, el.nextElementSibling]) if (sib && hasControlIn(sib)) return true;
      let child: Element = el;
      for (let up = 0; up < 2 && child.parentElement; up++) {
        const parent: Element = child.parentElement;
        for (const kid of Array.from(parent.children)) {
          if (kid === child) continue;
          if ((H.visible(kid) && isControl(kid)) || Array.from(kid.children).some((g) => H.visible(g) && (isControl(g) || Array.from(g.children).some((x) => H.visible(x) && isControl(x))))) return true;
        }
        if (parent.matches("details") && parent.querySelector(":scope > summary")) return true;
        child = parent;
      }
      return false;
    };

    const cands = Array.from(document.body.querySelectorAll("ul,ol,table,details,nav,section,aside,[role=list],[role=listbox],[role=grid],[role=table],[role=region],[role=tree],[role=feed]")).filter((el) => {
      if (el.matches("main") || !H.visible(el)) return false;
      if (el.closest("[role=menu],[role=dialog],[role=alertdialog]")) return false;
      return el.getBoundingClientRect().height > vh * 1.5;
    });
    const flagged: Element[] = [];
    const out: { summary: string; selector: string; text: string; box: ReturnType<typeof H.box>; data: Record<string, number | string | boolean> }[] = [];
    for (const el of cands) {
      if (hasControlIn(el) || hasControlNear(el)) continue;
      if (flagged.some((f) => f.contains(el))) continue;
      flagged.push(el);
      const r = el.getBoundingClientRect();
      const label = el.getAttribute("aria-label") || H.trim(el.querySelector("h1,h2,h3,h4,[role=heading]")?.textContent || "", 40) || "";
      const items = el.matches("ul,ol,[role=list]") ? el.children.length : el.querySelectorAll("li,tr,[role=listitem],[role=row]").length;
      out.push({
        summary: `${el.localName}${label ? ` "${H.trim(label, 40)}"` : ""} is ${(r.height / vh).toFixed(1)} viewports tall (${Math.round(r.height)}px, ${items} items) with no collapse, hide, filter or paging control within or beside it`,
        selector: H.path(el),
        text: H.trim((el as HTMLElement).innerText || "", 60),
        box: H.box(el),
        data: { height: Math.round(r.height), viewportHeight: vh, viewports: Math.round((r.height / vh) * 10) / 10, items },
      });
    }
    return out;
  });
  return raws.map((r) => toFinding("D", "candidate", cell.id, r));
};
