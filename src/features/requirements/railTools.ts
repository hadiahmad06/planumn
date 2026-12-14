"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { useDisplaySettings } from "@/features/plan-editor/displaySettings";

/**
 * The rail's "Tools" strip (Hadi's Claude): buttons near the top that scroll to, expand and focus a finder
 * section lower in the rail. The strip and the sections only share this event, so they stay decoupled.
 */
export type RailTool = "minors" | "double-dips" | "prereq-chain";
const EVENT = "planumn:rail-tool";

export function openRailTool(tool: RailTool) {
  window.dispatchEvent(new CustomEvent<RailTool>(EVENT, { detail: tool }));
}

/** Every collapsible tool section in the rail: the three the Tools strip opens, plus Lib Ed coverage. */
export type RailToolId = RailTool | "lib-ed";

/**
 * Open/closed state of a rail tool, remembered per browser in the display settings (like a program's collapsed list).
 * Tools start collapsed: open, three of them filled 60-95 % of a screen each (UI audit #271 Q1, Hadi's Claude, 2026-12-14).
 */
export function useToolOpen(tool: RailToolId): [boolean, Dispatch<SetStateAction<boolean>>] {
  const open = useDisplaySettings((s) => s.openTools.includes(tool));
  const setToolOpen = useDisplaySettings((s) => s.setToolOpen);
  const set = useCallback<Dispatch<SetStateAction<boolean>>>(
    (next) => {
      const current = useDisplaySettings.getState().openTools.includes(tool);
      setToolOpen(tool, typeof next === "function" ? next(current) : next);
    },
    [tool, setToolOpen],
  );
  return [open, set];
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
        scrollInRail(el);
        el.focus({ preventScroll: true });
      });
    };
    window.addEventListener(EVENT, onTool);
    return () => window.removeEventListener(EVENT, onTool);
  }, [tool, setOpen]);
  return toggle;
}

/** The nearest ancestor that scrolls vertically (the rail's `aside` on desktop; `main` on mobile), or null. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

const TOP_CLEARANCE = 64; // the sticky app header is 56px tall: keep the toggle clear of it

/** Bring `el` near the top of the rail's own scroll container, never moving the window when a container scrolls. */
function scrollInRail(el: HTMLElement) {
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const box = scrollParent(el);
  if (box) {
    const clearance = Math.max(16, TOP_CLEARANCE - box.getBoundingClientRect().top);
    const top = box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - clearance;
    box.scrollTo({ top: Math.max(0, top), behavior });
  } else {
    window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - TOP_CLEARANCE), behavior });
  }
}

// The double-dip finder already computes its count; it publishes it here so the strip can show "Double-dips (N)".
export type DipCount = number | "loading" | null;
let dipCount: DipCount = null;
const listeners = new Set<() => void>();
export function publishDoubleDipCount(n: DipCount) {
  if (n === dipCount) return;
  dipCount = n;
  listeners.forEach((l) => l());
}
export function useDoubleDipCount(): DipCount {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => dipCount,
    () => null,
  );
}
