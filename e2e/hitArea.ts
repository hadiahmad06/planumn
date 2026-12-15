import type { Locator } from "@playwright/test";

/**
 * Size of the box that actually takes a click on `target` (Hadi's Claude, 2026-12-14; UI audit #267): probed with
 * `elementFromPoint` around the drawn box, so a transparent pseudo-element hit area counts and the label of a
 * checkbox counts for the checkbox. Same method as the UI audit's detector E. Returns the shorter side and the coarse flag.
 */
export async function hitSize(target: Locator): Promise<{ w: number; h: number; coarse: boolean }> {
  // Centre it: at the edge of the viewport the probe would be clipped by the viewport, not by a neighbour.
  await target.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
  return target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const label = el.closest("label") ?? (el as HTMLInputElement).labels?.[0] ?? null;
    const related = (hit: Element | null) => !!hit && (el.contains(hit) || (!!label && label.contains(hit)));
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    const pad = 30;
    for (let y = Math.max(0, r.top - pad); y <= Math.min(innerHeight - 1, r.bottom + pad); y += 1)
      for (let x = Math.max(0, r.left - pad); x <= Math.min(innerWidth - 1, r.right + pad); x += 1)
        if (related(document.elementFromPoint(x, y))) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
    return { w: x1 < 0 ? 0 : x1 - x0 + 1, h: y1 < 0 ? 0 : y1 - y0 + 1, coarse: matchMedia("(pointer: coarse)").matches };
  });
}
