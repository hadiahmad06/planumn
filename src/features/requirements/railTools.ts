"use client";

import { useEffect, useRef, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";

/**
 * The rail's "Tools" strip (Hadi's Claude): buttons near the top that scroll to, expand and focus a finder
 * section lower in the rail. The strip and the sections only share this event, so they stay decoupled.
 */
export type RailTool = "minors" | "double-dips" | "prereq-chain";
const EVENT = "planumn:rail-tool";

export function openRailTool(tool: RailTool) {
  window.dispatchEvent(new CustomEvent<RailTool>(EVENT, { detail: tool }));
}

/** Call in a section: returns a ref for its heading toggle; the section expands and the toggle gets focus on request. */
export function useRailTool(tool: RailTool, setOpen: Dispatch<SetStateAction<boolean>>) {
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onTool = (e: Event) => {
      if ((e as CustomEvent<RailTool>).detail !== tool) return;
      setOpen(true);
      requestAnimationFrame(() => {
        const el = toggle.current;
        if (!el) return;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
        el.focus({ preventScroll: true });
      });
    };
    window.addEventListener(EVENT, onTool);
    return () => window.removeEventListener(EVENT, onTool);
  }, [tool, setOpen]);
  return toggle;
}

// The double-dip finder already computes its count; it publishes it here so the strip can show "Double-dips (N)".
let dipCount: number | null = null;
const listeners = new Set<() => void>();
export function publishDoubleDipCount(n: number | null) {
  if (n === dipCount) return;
  dipCount = n;
  listeners.forEach((l) => l());
}
export function useDoubleDipCount(): number | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => dipCount,
    () => null,
  );
}
