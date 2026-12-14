"use client";

import { useSyncExternalStore } from "react";

/**
 * The plan header goes compact (only the title row is pinned; the status chips scroll with the page and the
 * More menu brings them back) when the window is narrow OR short, not only on phones: a 1280x800 window at
 * 200 % zoom is 640x400 CSS px, and the full header (up to ~385px with its banner) would cover the schedule on
 * any window under about 560px tall (Hadi's Claude, 2026-12-14; UI audit P1/B).
 */
const QUERY = "(max-width: 767px), (max-height: 559px)";

function subscribe(cb: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", cb);
  return () => mql.removeEventListener("change", cb);
}

/** True when the plan header should use its compact layout. Server render assumes desktop. */
export function useCompactHeader(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
