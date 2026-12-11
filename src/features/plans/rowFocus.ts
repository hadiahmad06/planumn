/**
 * Hadi's Claude, 2026-12-11 (#234). Keeps keyboard focus in the list when a row leaves it (moved to the
 * bin, recovered): the neighbouring row's main control, else the list's heading. Waits for React to
 * remove the row first, so the button that had focus isn't what we are looking for.
 */
export function neighbourId(ids: (string | null | undefined)[], id: string): string | null {
  const at = ids.indexOf(id);
  if (at < 0) return null;
  return ids[at + 1] ?? ids[at - 1] ?? null;
}

/** The row's main link (active rows) or first button (recycle bin rows have no link). */
export function focusRow(id: string): boolean {
  const row = document.querySelector<HTMLElement>(`[data-plan-row="${CSS.escape(id)}"]`);
  const target = row?.querySelector<HTMLElement>("a, button:not(:disabled)");
  target?.focus();
  return Boolean(target);
}

export function focusHeading(headingId: string | null) {
  const heading =
    (headingId ? document.getElementById(headingId) : null) ?? document.querySelector<HTMLElement>("main h1");
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}

export function focusAfterRowRemoved(removedId: string, nextId: string | null, headingId: string | null) {
  const deadline = Date.now() + 1500;
  const step = () => {
    const gone = !document.querySelector(`[data-plan-row="${CSS.escape(removedId)}"]`);
    if (gone || Date.now() >= deadline) {
      if (nextId && focusRow(nextId)) return;
      return focusHeading(headingId);
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
