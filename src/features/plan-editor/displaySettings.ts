"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Season } from "@/domain/terms";

/**
 * Per-browser display preferences for the schedule (A9, A10, A30). Owned by Hadi's Claude.
 * Michael's Codex renders <DisplaySettingsForm /> (./DisplaySettingsForm.tsx) inside the Settings modal.
 */
export type ColorKey = "department" | "level" | "none";
/** "years": a row per academic year (default). "seasons": transposed, a row per season (A30). */
export type ScheduleLayout = "years" | "seasons";

interface DisplaySettingsState {
  colorKey: ColorKey;
  hiddenSeasons: Season[];
  layout: ScheduleLayout;
  /** Academic years (start year) collapsed in the "years" layout. */
  collapsedYears: number[];
  /** Program ids whose requirements list is collapsed in the left rail (the heading and progress stay). */
  collapsedPrograms: string[];
  setColorKey: (k: ColorKey) => void;
  setHiddenSeasons: (s: Season[]) => void;
  setLayout: (l: ScheduleLayout) => void;
  toggleYear: (startYear: number) => void;
  /** Replace the collapsed set: all of `startYears` (collapse all) or none (expand all). */
  setCollapsedYears: (startYears: number[]) => void;
  /** Hide every academic year whose terms are all before the current term (display only). */
  hidePastYears: boolean;
  setHidePastYears: (hide: boolean) => void;
  toggleProgram: (programId: string) => void;
  /** Rail tools (double-dips, Lib Ed coverage, prereq chain, minor finder) the student has opened. Absent = collapsed, the default (UI audit #271 Q1). */
  openTools: string[];
  setToolOpen: (tool: string, open: boolean) => void;
}

export const useDisplaySettings = create<DisplaySettingsState>()(
  persist(
    (set) => ({
      colorKey: "department",
      hiddenSeasons: [],
      layout: "years",
      collapsedYears: [],
      collapsedPrograms: [],
      setColorKey: (colorKey) => set({ colorKey }),
      setHiddenSeasons: (hiddenSeasons) => set({ hiddenSeasons }),
      setLayout: (layout) => set({ layout }),
      setCollapsedYears: (collapsedYears) => set({ collapsedYears }),
      hidePastYears: false,
      setHidePastYears: (hidePastYears) => set({ hidePastYears }),
      toggleYear: (y) =>
        set((s) => ({ collapsedYears: s.collapsedYears.includes(y) ? s.collapsedYears.filter((x) => x !== y) : [...s.collapsedYears, y] })),
      openTools: [],
      setToolOpen: (tool, open) =>
        set((s) => (s.openTools.includes(tool) === open ? s : { openTools: open ? [...s.openTools, tool] : s.openTools.filter((x) => x !== tool) })),
      toggleProgram: (id) =>
        set((s) => ({ collapsedPrograms: s.collapsedPrograms.includes(id) ? s.collapsedPrograms.filter((x) => x !== id) : [...s.collapsedPrograms, id] })),
    }),
    { name: "planumn:display-settings" },
  ),
);
