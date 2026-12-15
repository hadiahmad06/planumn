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
  if (trigger instanceof HTMLElement) return trigger;
  // A context menu has no trigger button: return to the element that opened it (right-click, long press, Shift+F10).
  if (menu && contextOpener?.isConnected) return contextOpener;
  return active;
}

let contextOpener: HTMLElement | null = null;

/** The nearest focusable element at/above `target`: what a context menu opened on it should hand focus back to. */
export function focusableAt(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? target.closest<HTMLElement>("button,a[href],input,select,textarea,[tabindex]:not([tabindex='-1'])") : null;
  return el;
}

/** Remember the element a context menu was opened from (`null` forgets it). Context menus have no trigger button. */
export function rememberContextOpener(el: HTMLElement | null) {
  contextOpener = el;
}

/** Give focus back to `el`, unless the user already focused something else (#282: never steal focus). */
export function restoreFocus(el: HTMLElement | null, e: Event) {
  if (!el?.isConnected || el === document.body) return;
  e.preventDefault();
  const active = document.activeElement;
  if (!active || active === document.body) el.focus();
}
