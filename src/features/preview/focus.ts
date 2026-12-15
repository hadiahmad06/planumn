/**
 * Focus management for course previews (#141). Written by Hadi's Claude (a11y worker, 2026-12-07).
 *
 * A pinned preview is a non-modal dialog: opening it moves focus into it, and closing it (Close button
 * or Escape) puts focus back on whatever opened it (a plan card, a search result, a requirement chip).
 * The opener is a DOM node, not state, so it lives here instead of in the zustand store.
 */

/** Marks every preview panel, so "is focus already inside a preview?" is one `closest` call. */
export const PANEL_ATTR = "data-preview-panel";

import { focusReturnTarget } from "@/components/ui/returnFocus";

const openers = new Map<number, HTMLElement>();

/** Remember what had focus when `id` was opened. Ignores focus that is already inside a preview. */
export function rememberOpener(id: number): void {
  if (typeof document === "undefined") return;
  const active = document.activeElement;
  if (active?.closest(`[${PANEL_ATTR}]`)) return;
  // From a menu item (Details), the opener is the menu's trigger or, for a context menu, the card it was opened on.
  const el = focusReturnTarget(active);
  if (el) openers.set(id, el);
}

/** The remembered opener for `id`, forgotten once taken. */
export function takeOpener(id: number): HTMLElement | null {
  const el = openers.get(id) ?? null;
  openers.delete(id);
  return el;
}

/** Put focus back on the opener if it is still on the page. Returns whether it did. */
export function restoreOpener(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

/**
 * Whether an Escape keydown should close the newest pinned preview. Escape belongs to whatever else is
 * handling it first: a text field, an open menu/listbox/modal dialog, or a handler that already used it.
 */
export function escapeClosesPreview(event: KeyboardEvent): boolean {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(`[${PANEL_ATTR}]`)) return true;
  if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='combobox']")) return false;
  return !document.querySelector("[role='menu'], [role='listbox'], [role='dialog'][aria-modal='true']");
}
