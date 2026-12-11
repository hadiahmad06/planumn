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
      if (!(nextId && focusRow(nextId))) focusHeading(headingId);
      keepFocusInPage();
      return;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * The element we just focused can unmount a moment later: signed in, moving the last browser plan to the
 * bin hides the whole "In your browser" section, heading included (#236 review). If focus has fallen to
 * <body> by the next frames, put it on the page heading.
 */
function keepFocusInPage() {
  let frames = 3;
  const check = () => {
    if (document.activeElement && document.activeElement !== document.body) {
      if (--frames > 0) requestAnimationFrame(check);
      return;
    }
    focusHeading(null);
  };
  requestAnimationFrame(check);
}
