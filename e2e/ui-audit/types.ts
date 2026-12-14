import type { Page } from "@playwright/test";

/**
 * Shared types for the UI audit detectors (docs/agent/ui-audit-plan.md §4–§5). Hadi's Claude, 2026-12-14.
 * Every detector is a function `(page, cell) => Promise<Finding[]>` exported from
 * `e2e/ui-audit/detectors/<kind>.ts`, so the cell runner can call them all the same way.
 */

/** The audit kinds from the plan (§2/§5). `axe` and `keyboard` are the extra checks in the "+" row. */
export type Kind = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "axe" | "keyboard";

export type Layout = "years" | "seasons";
export type Theme = "light" | "dark";
export type Width = 375 | 768 | 1024 | 1280 | 1920;
export type PlanKind = "empty" | "smoke" | "heavy1" | "heavy2";
export type Who = "signed-out" | "signed-in" | "shared";
export type ScrollPos = "top" | "middle" | "bottom";

/** One combination of axis values (§4). Toggles that don't apply to a page are ignored there. */
export interface Cell {
  id: string; // stable, e.g. "heavy1-dark-seasons-1280-hidePast"
  page: "editor" | "my-plans" | "share" | "home" | "import" | "info";
  plan: PlanKind;
  theme: Theme;
  width: Width;
  layout: Layout;
  hideSummers: boolean;
  hidePastYears: boolean;
  hideCompleted: boolean;
  who: Who;
  touch: boolean; // `hover: none`, coarse pointer
  reducedMotion: boolean;
  zoom200: boolean;
  forcedColors: boolean;
}

/** Where on the page a finding was seen. */
export interface Where {
  scroll?: ScrollPos;
  selector?: string; // short, stable-ish CSS path or role+name
  text?: string; // the visible text involved, trimmed to ~80 chars
  box?: { x: number; y: number; width: number; height: number };
}

export interface Finding {
  kind: Kind;
  /** One-line statement of the defect, written for a person ("Season label is 11px, under 12px"). */
  summary: string;
  cell: string; // Cell.id that reproduces it
  where: Where;
  /** "defect": a detector rule failed. "candidate": needs a person's judgement (C, D, F, G per §5). */
  severity: "defect" | "candidate";
  /** Optional measured values backing the claim (sizes, contrast, counts). */
  data?: Record<string, number | string | boolean>;
}

export type Detector = (page: Page, cell: Cell) => Promise<Finding[]>;
