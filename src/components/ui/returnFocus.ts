/**
 * Where focus should go when a dialog closes. Normally the element that was focused when it opened. A dialog
 * opened from a menu item has a problem: the item unmounts with the menu, so the opener is gone. Radix labels
 * every menu `aria-labelledby` its trigger button, so return to that button instead. Hadi's Claude, 2026-12-15.
 */
export function focusReturnTarget(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menu = active.closest('[role="menu"]');
  const triggerId = menu?.getAttribute("aria-labelledby");
  const trigger = triggerId ? document.getElementById(triggerId) : null;
  return trigger instanceof HTMLElement ? trigger : active;
}

/** Give focus back to `el`, unless the user already focused something else (#282: never steal focus). */
export function restoreFocus(el: HTMLElement | null, e: Event) {
  if (!el?.isConnected || el === document.body) return;
  e.preventDefault();
  const active = document.activeElement;
  if (!active || active === document.body) el.focus();
}
