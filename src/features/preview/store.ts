"use client";

import { create } from "zustand";
import type { CourseId } from "@/domain/course";
import { rememberOpener } from "./focus";

/**
 * Course preview state. Owned by Michael's Codex (A11–A12). Initial version by Hadi's Claude.
 *
 * Contract other features rely on (keep these three calls working):
 *   - `openPreview(id)`   click on a course anywhere → persistent preview panel
 *   - `hoverPreview(id)`  hover → temporary preview; `hoverPreview(null)` on leave
 *   - `closePreview(id)`
 *
 * Focus (#141, Hadi's Claude): `openPreview` remembers the focused element as the opener and asks the
 * panel to take focus (`focusRequest`); `raisePreview` only brings a panel to the front.
 */
interface PreviewState {
  /** Persistent panels, most recently opened last. */
  pinned: CourseId[];
  hovered: CourseId | null;
  /** Bumped by every `openPreview`: the panel for `id` moves focus into itself once per `n`. */
  focusRequest: { id: CourseId; n: number } | null;
  openPreview: (id: CourseId) => void;
  /** Bring an open panel to the front without asking for focus (used when focus or a pointer is already in it). */
  raisePreview: (id: CourseId) => void;
  closePreview: (id: CourseId) => void;
  hoverPreview: (id: CourseId | null) => void;
}

export const usePreviewStore = create<PreviewState>()((set) => ({
  pinned: [],
  hovered: null,
  focusRequest: null,
  openPreview: (id) => {
    rememberOpener(id);
    set((s) => ({
      pinned: [...s.pinned.filter((p) => p !== id), id],
      focusRequest: { id, n: (s.focusRequest?.n ?? 0) + 1 },
    }));
  },
  raisePreview: (id) =>
    set((s) => (s.pinned[s.pinned.length - 1] === id || !s.pinned.includes(id) ? s : { pinned: [...s.pinned.filter((p) => p !== id), id] })),
  closePreview: (id) =>
    set((s) => ({ pinned: s.pinned.filter((p) => p !== id) })),
  hoverPreview: (id) => set({ hovered: id }),
}));
