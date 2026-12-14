import type { Detector } from "../types";
import { installHelpers, toFinding, type Raw } from "./domHelpers";

/**
 * Detector C, weight and size (docs/agent/ui-audit-plan.md §5; Hadi's Claude, 2026-12-14). CANDIDATES for a person's
 * judgement (severity "candidate"), never defects: the right size of a label is a design call.
 *
 * Rules (all from computed styles, at the page's current scroll position and with its current panels open):
 *  1. structural labels under 12px, or smaller than the content under them. A label is: a heading (h1-h6, role=heading,
 *     legend, summary, th, caption); an UPPERCASE letter-spaced short text (the app's section/season/semester labels:
 *     `text-micro … tracking-wide uppercase`); a credit or course total ("12 cr", "5 courses"); a badge or pill (a
 *     fully rounded, filled or outlined, short text: kind chips, the workload pill, count pills).
 *  2. default-open panels taller than 40% of the viewport (a region, aside, details[open] or labelled group that is not
 *     the page's own scroll area).
 *  3. primary actions rendered as links under 14px: an <a>, or a button styled as a link (no fill, no border), whose text
 *     starts with an action verb (add, import, export, share, save, ...).
 *
 * Findings are deduplicated per rule + element signature (tag, role, classes, size) with the count and one example, so
 * 15 identical semester headings are one row. Skips elements that are hidden, aria-hidden or sr-only.
 */
interface CRaw extends Raw {
  sig: string;
  count: number;
}

export const detector: Detector = async (page, cell) => {
  await installHelpers(page);
  const raws = await page.evaluate(() => {
    const H = (window as unknown as { __auditCD: { trim(s: string, n: number): string; path(e: Element): string; name(e: Element): string; box(e: Element): { x: number; y: number; width: number; height: number }; visible(e: Element): boolean } }).__auditCD;
    const out = new Map<string, { rule: string; sig: string; summary: string; selector: string; text: string; box: ReturnType<typeof H.box>; data: Record<string, number | string | boolean>; count: number }>();
    const add = (rule: string, sigParts: string[], summary: string, el: Element, data: Record<string, number | string | boolean>) => {
      const sig = rule + "|" + sigParts.join("|");
      const hit = out.get(sig);
      if (hit) {
        hit.count++;
        return;
      }
      out.set(sig, { rule, sig, summary, selector: H.path(el), text: H.trim((el as HTMLElement).innerText || el.textContent || "", 60), box: H.box(el), data: { ...data, rule }, count: 1 });
    };
    const cls = (el: Element) => (typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 8).join(" ") : "");
    const px = (v: string) => parseFloat(v) || 0;
    const isInteractive = (el: Element) => el.matches("a[href],button,input,select,textarea,[role=button],[role=link],[role=tab],[role=menuitem]");
    const ownText = (el: Element) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
    // Leaf-ish: text of its own, and no child element that carries text of its own (an icon or two is fine).
    const isLeafy = (el: Element) => !!(el.textContent || "").trim() && Array.from(el.children).every((c) => !(c.textContent || "").trim() || c.matches("span,b,strong,em,i,svg"));

    /** The dominant font size (by characters) of text near `el`, outside it and outside other labels. */
    const contentSize = (el: Element): number | null => {
      let scope: Element | null = el.parentElement;
      for (let up = 0; scope && up < 4; up++, scope = scope.parentElement) {
        const sizes = new Map<number, number>();
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const t = (n.textContent || "").replace(/\s+/g, " ").trim();
          const p = n.parentElement;
          if (t.length < 3 || !p || el.contains(p) || !H.visible(p) || p.closest("h1,h2,h3,h4,h5,h6,[role=heading],legend,summary,th,button,[aria-hidden=true]")) continue;
          const cs = getComputedStyle(p);
          if (cs.textTransform === "uppercase") continue;
          const size = Math.round(px(cs.fontSize) * 2) / 2;
          sizes.set(size, (sizes.get(size) ?? 0) + t.length);
        }
        const total = Array.from(sizes.values()).reduce((a, b) => a + b, 0);
        if (total >= 20) return Array.from(sizes.entries()).sort((a, b) => b[1] - a[1])[0][0];
      }
      return null;
    };

    // ---- Rule 1: structural labels --------------------------------------------------------------------------------
    const seen = new Set<Element>();
    const labelKind = (el: Element, cs: CSSStyleDeclaration): string | null => {
      const text = (el as HTMLElement).innerText?.trim() ?? "";
      if (!text || text.length > 90) return null;
      if (el.matches("h1,h2,h3,h4,h5,h6,[role=heading],legend,summary,th,caption")) return "heading";
      if (isInteractive(el) && !el.closest("h1,h2,h3,h4,h5,h6,[role=heading]")) return isPill(el, cs) ? "badge" : null;
      if (text.length <= 40 && cs.textTransform === "uppercase" && px(cs.letterSpacing) > 0 && Number(cs.fontWeight) >= 500 && isLeafy(el)) return "section label";
      if (text.length <= 50 && /(^|[\s·])\d+(\.\d+)?(\s*[-–]\s*\d+(\.\d+)?)?\s*(cr|credits?|courses?|slots?|units?)\b/i.test(text) && isLeafy(el) && !isInteractive(el)) return "total";
      if (isPill(el, cs) && text.length <= 30 && isLeafy(el)) return "badge";
      return null;
    };
    function isPill(el: Element, cs: CSSStyleDeclaration) {
      const r = el.getBoundingClientRect();
      const radius = px(cs.borderTopLeftRadius);
      const filled = cs.backgroundColor !== "rgba(0, 0, 0, 0)" || px(cs.borderTopWidth) > 0;
      return filled && r.height <= 36 && radius >= r.height / 2 - 1 && ((el as HTMLElement).innerText || "").trim().length <= 30;
    }
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      if (seen.has(el) || el.closest("svg,script,style,noscript") || !H.visible(el)) continue;
      const cs = getComputedStyle(el);
      if (!ownText(el) && !el.matches("h1,h2,h3,h4,h5,h6,[role=heading],legend,summary,th,caption")) {
        // A pill or heading with its text in a child span: handled when the container itself matches.
        if (!isPill(el, cs)) continue;
      }
      const kind = labelKind(el, cs);
      if (!kind) continue;
      // Headings that wrap one button or link: judge the text's own size (the control's), not the wrapper's.
      const sizeEl = (kind === "heading" && el.querySelector(":scope > button, :scope > a")) || el;
      const size = px(getComputedStyle(sizeEl).fontSize);
      const under = size < 12;
      const content = kind === "heading" || kind === "section label" ? contentSize(el) : null;
      const smaller = content !== null && size < content - 0.5;
      if (!under && !smaller) continue;
      seen.add(el);
      for (const inner of Array.from(el.querySelectorAll("*"))) seen.add(inner); // a heading's own button or span is the same label
      const reasons = [under ? "under 12px" : "", smaller ? `smaller than the ${content}px content under it` : ""].filter(Boolean).join(" and ");
      const text = H.trim((el as HTMLElement).innerText || "", 50);
      add("small-label", [kind, el.localName, el.getAttribute("role") ?? "", cls(el), String(size), smaller ? "smaller" : ""], `${kind[0].toUpperCase()}${kind.slice(1)} "${text}" is ${Math.round(size * 10) / 10}px, ${reasons}`, el, {
        kind,
        fontSize: Math.round(size * 10) / 10,
        ...(content !== null ? { contentFontSize: content } : {}),
      });
    }

    // ---- Rule 2: default-open panels taller than 40% of the viewport ---------------------------------------------
    const vh = window.innerHeight;
    const panels = document.body.querySelectorAll("aside,[role=region],[role=complementary],section[aria-label],details[open],fieldset,[role=group][aria-label],[data-panel]");
    for (const el of Array.from(panels)) {
      if (!H.visible(el) || el.closest("[role=dialog],[role=menu],[role=alertdialog]")) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const scroller = /(auto|scroll)/.test(cs.overflowY);
      // The page's own scroll areas (the rail aside, the editor main) are layout, not a panel the user could close.
      if (scroller && r.height >= vh * 0.85) continue;
      if (el.matches("main") || r.height <= vh * 0.4) continue;
      const hasToggle = !!el.querySelector("summary,[aria-expanded]") || !!el.previousElementSibling?.querySelector?.("[aria-expanded]") || el.matches("details");
      const label = el.getAttribute("aria-label") || H.trim(el.querySelector("h1,h2,h3,h4,[role=heading]")?.textContent || "", 50) || el.localName;
      add("tall-panel", [el.localName, el.getAttribute("role") ?? "", cls(el)], `Panel "${H.trim(label, 50)}" is open by default and ${Math.round((r.height / vh) * 100)}% of the ${vh}px viewport tall`, el, {
        height: Math.round(r.height),
        viewportHeight: vh,
        percentOfViewport: Math.round((r.height / vh) * 100),
        hasToggle,
      });
    }

    // ---- Rule 3: primary actions rendered as links under 14px ----------------------------------------------------
    const VERB = /^(\+\s*)?(add|new|create|import|export|share|save|download|upload|start|get started|autofill|register|sign (in|up)|log ?in|check|find|apply|send|open|try|show all|expand all|collapse all|undo|retry|reset)\b/i;
    for (const el of Array.from(document.body.querySelectorAll("a[href],button,[role=link],[role=button]"))) {
      if (!H.visible(el)) continue;
      const cs = getComputedStyle(el);
      const linkLike = el.matches("a[href],[role=link]") || (cs.backgroundColor === "rgba(0, 0, 0, 0)" && px(cs.borderTopWidth) === 0 && px(cs.paddingLeft) <= 6);
      const text = ((el as HTMLElement).innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      if (!linkLike || !VERB.test(text) || text.length > 60) continue;
      const size = px(cs.fontSize);
      if (size >= 14) continue;
      add("small-action-link", [el.localName, cls(el), String(size)], `Action "${H.trim(text, 40)}" is a ${el.localName === "a" ? "link" : "plain-text button"} at ${Math.round(size * 10) / 10}px, under 14px`, el, { fontSize: Math.round(size * 10) / 10 });
    }

    return Array.from(out.values());
  });

  return raws.map((r) => {
    const raw: CRaw = { summary: r.count > 1 ? `${r.summary} (x${r.count} like it)` : r.summary, selector: r.selector, text: r.text, box: r.box, data: { ...r.data, count: r.count }, sig: r.sig, count: r.count };
    return toFinding("C", "candidate", cell.id, raw);
  });
};
