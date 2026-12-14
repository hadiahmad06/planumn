import type { Cell, Layout, PlanKind, Theme, Width, Who } from "./types";

/**
 * The UI audit's cells (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §4).
 *
 * - PAIRWISE set: a seeded, deterministic greedy all-pairs generator (AETG style) over the §4 axes. Every pair of axis
 *   values appears in at least one cell, for the pairs that can co-occur: an axis that does not apply to a page (layout
 *   and the View toggles on the home page, say) is not part of that page's pairs and is fixed at its default there.
 * - EDGE set (mandatory): both heavy fixtures x dark x every layout x 375 and 1280.
 * The seed comes from `E2E_AUDIT_SEED` (default below) and is recorded in the run's output.
 */
export const DEFAULT_SEED = 20261214;

export interface AuditCell extends Cell {
  set: "edge" | "pairwise";
  scenario: string;
  /** Take kind-H screenshots (edge set + a seeded 10% of the pairwise set). */
  screenshots: boolean;
  /** The page's URL path, for the pages that are not the editor. */
  path?: string;
}

interface Scenario {
  id: string;
  page: Cell["page"];
  plan: PlanKind;
  who: Who;
  /** Axes that apply (the others are fixed at their defaults and take no part in the pairs). */
  axes: Set<string>;
  path?: string;
}

const BASE = ["theme", "width", "touch", "reducedMotion", "zoom200", "forcedColors"];
const VIEW = ["layout", "hideSummers", "hidePastYears", "hideCompleted"];
const ALL = new Set([...BASE, ...VIEW]);
const PLAIN = new Set(BASE);

export const SCENARIOS: Scenario[] = [
  { id: "ed-empty", page: "editor", plan: "empty", who: "signed-out", axes: PLAIN },
  { id: "ed-smoke", page: "editor", plan: "smoke", who: "signed-out", axes: PLAIN },
  { id: "ed-heavy1", page: "editor", plan: "heavy1", who: "signed-out", axes: ALL },
  { id: "ed-heavy2", page: "editor", plan: "heavy2", who: "signed-out", axes: ALL },
  { id: "ed-heavy1-in", page: "editor", plan: "heavy1", who: "signed-in", axes: ALL },
  { id: "my-plans", page: "my-plans", plan: "heavy2", who: "signed-in", axes: PLAIN, path: "/plans" },
  { id: "share-heavy1", page: "share", plan: "heavy1", who: "shared", axes: PLAIN },
  { id: "share-heavy2", page: "share", plan: "heavy2", who: "shared", axes: PLAIN },
  { id: "home", page: "home", plan: "empty", who: "signed-out", axes: PLAIN, path: "/" },
  { id: "import", page: "import", plan: "empty", who: "signed-out", axes: PLAIN, path: "/plan/import" },
  { id: "info", page: "info", plan: "empty", who: "signed-out", axes: PLAIN, path: "/info/privacy" },
];

const WIDTHS: Width[] = [375, 768, 1024, 1280, 1920];
const AXES: Record<string, (string | number | boolean)[]> = {
  scenario: SCENARIOS.map((s) => s.id),
  theme: ["light", "dark"],
  width: WIDTHS,
  layout: ["years", "seasons"],
  hideSummers: [false, true],
  hidePastYears: [false, true],
  hideCompleted: [false, true],
  touch: [false, true],
  reducedMotion: [false, true],
  zoom200: [false, true],
  forcedColors: [false, true],
};
const AXIS_NAMES = Object.keys(AXES);
const DEFAULTS: Record<string, string | number | boolean> = { theme: "light", width: 1280, layout: "years", hideSummers: false, hidePastYears: false, hideCompleted: false, touch: false, reducedMotion: false, zoom200: false, forcedColors: false };

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Assign = Record<string, string | number | boolean>;
const key = (a: string, av: unknown, b: string, bv: unknown) => `${a}=${av}|${b}=${bv}`;

/** Every (axis=value, axis=value) pair that can occur in some cell. */
function requiredPairs(): Set<string> {
  const req = new Set<string>();
  for (const s of SCENARIOS) {
    const axes = AXIS_NAMES.filter((a) => a !== "scenario" && s.axes.has(a));
    for (const a of axes) for (const av of AXES[a]) req.add(key("scenario", s.id, a, av));
    for (let i = 0; i < axes.length; i++)
      for (let j = i + 1; j < axes.length; j++) for (const av of AXES[axes[i]]) for (const bv of AXES[axes[j]]) req.add(key(axes[i], av, axes[j], bv));
  }
  return req;
}

function pairsOf(cell: Assign): string[] {
  const s = SCENARIOS.find((x) => x.id === cell.scenario)!;
  const axes = AXIS_NAMES.filter((a) => a === "scenario" || s.axes.has(a));
  const out: string[] = [];
  for (let i = 0; i < axes.length; i++) for (let j = i + 1; j < axes.length; j++) out.push(key(axes[i], cell[axes[i]], axes[j], cell[axes[j]]));
  return out;
}

export interface Pairwise {
  cells: Assign[];
  covered: number;
  required: number;
}

export function generatePairwise(seed: number): Pairwise {
  const random = rng(seed);
  const req = requiredPairs();
  const left = new Set(req);
  const cells: Assign[] = [];
  const shuffle = <T>(xs: T[]) => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const gain = (cell: Assign) => pairsOf(cell).reduce((n, p) => n + (left.has(p) ? 1 : 0), 0);
  while (left.size > 0) {
    let best: Assign | null = null;
    let bestGain = -1;
    for (let tries = 0; tries < 40; tries++) {
      // Scenario first: favour the one with the most uncovered pairs, with some noise.
      const counts = new Map<string, number>();
      for (const p of left) {
        const m = /^scenario=([^|]+)\|/.exec(p);
        if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
      }
      const scenarios = shuffle(SCENARIOS.map((s) => s.id)).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) + (random() - 0.5) * 6);
      const cell: Assign = { scenario: scenarios[tries < 10 ? 0 : tries % scenarios.length], ...DEFAULTS };
      const s = SCENARIOS.find((x) => x.id === cell.scenario)!;
      const chosen: string[] = ["scenario"];
      for (const axis of shuffle(AXIS_NAMES.filter((a) => a !== "scenario" && s.axes.has(a)))) {
        let pick = AXES[axis][0];
        let pickGain = -1;
        for (const v of shuffle(AXES[axis])) {
          let g = 0;
          for (const c of chosen) if (left.has(key(c, cell[c], axis, v)) || left.has(key(axis, v, c, cell[c]))) g++;
          if (g > pickGain) [pick, pickGain] = [v, g];
        }
        cell[axis] = pick;
        chosen.push(axis);
      }
      const g = gain(cell);
      if (g > bestGain) [best, bestGain] = [cell, g];
    }
    for (const p of pairsOf(best!)) left.delete(p);
    cells.push(best!);
  }
  return { cells, covered: req.size - left.size, required: req.size };
}

function cellId(prefix: string, c: Assign, s: Scenario) {
  const parts = [prefix + s.id, c.theme, s.axes.has("layout") ? c.layout : null, c.width];
  if (c.hideSummers && s.axes.has("hideSummers")) parts.push("noSummers");
  if (c.hidePastYears && s.axes.has("hidePastYears")) parts.push("hidePast");
  if (c.hideCompleted && s.axes.has("hideCompleted")) parts.push("hideDone");
  if (c.touch) parts.push("touch");
  if (c.reducedMotion) parts.push("rm");
  if (c.zoom200) parts.push("z200");
  if (c.forcedColors) parts.push("fc");
  return parts.filter((p) => p !== null).join("-");
}

function toCell(a: Assign, set: AuditCell["set"], screenshots: boolean): AuditCell {
  const s = SCENARIOS.find((x) => x.id === a.scenario)!;
  return {
    id: cellId(set === "edge" ? "edge-" : "", a, s),
    page: s.page,
    plan: s.plan,
    theme: a.theme as Theme,
    width: a.width as Width,
    layout: a.layout as Layout,
    hideSummers: Boolean(a.hideSummers),
    hidePastYears: Boolean(a.hidePastYears),
    hideCompleted: Boolean(a.hideCompleted),
    who: s.who,
    touch: Boolean(a.touch),
    reducedMotion: Boolean(a.reducedMotion),
    zoom200: Boolean(a.zoom200),
    forcedColors: Boolean(a.forcedColors),
    set,
    scenario: s.id,
    screenshots,
    path: s.path,
  };
}

export interface CellPlan {
  seed: number;
  cells: AuditCell[];
  edge: number;
  pairwise: number;
  pairsCovered: number;
  pairsRequired: number;
  screenshotSample: string[];
}

/** Heavy fixtures x dark x every layout x 375 and 1280 (signed out, editor). The fixture's own View settings stay (heavy 2 hides summers). */
export function edgeCells(): AuditCell[] {
  const out: AuditCell[] = [];
  for (const scenario of ["ed-heavy1", "ed-heavy2"])
    for (const layout of ["years", "seasons"])
      for (const width of [375, 1280])
        out.push(toCell({ ...DEFAULTS, scenario, theme: "dark", layout, width, hideSummers: scenario === "ed-heavy2" }, "edge", true));
  return out;
}

export function buildCells(seed = Number(process.env.E2E_AUDIT_SEED ?? DEFAULT_SEED)): CellPlan {
  const pw = generatePairwise(seed);
  const edge = edgeCells();
  const taken = new Set(edge.map((c) => c.id));
  const pairwise = pw.cells.map((a) => toCell(a, "pairwise", false)).filter((c, i, all) => !taken.has(c.id) && all.findIndex((o) => o.id === c.id) === i);
  // A seeded 10% of the pairwise set gets screenshots.
  const random = rng(seed ^ 0x5eed);
  const order = pairwise.map((_, i) => i).sort(() => random() - 0.5);
  const sample = order.slice(0, Math.ceil(pairwise.length * 0.1));
  for (const i of sample) pairwise[i].screenshots = true;
  return {
    seed,
    cells: [...edge, ...pairwise],
    edge: edge.length,
    pairwise: pairwise.length,
    pairsCovered: pw.covered,
    pairsRequired: pw.required,
    screenshotSample: sample.map((i) => pairwise[i].id),
  };
}

/** CSS viewport for a cell. 200 % zoom is emulated by halving the CSS viewport (see `contextOptions`). */
export function viewportOf(cell: Cell) {
  const heights: Record<number, number> = { 375: 812, 768: 1024, 1024: 768, 1280: 800, 1920: 1080 };
  const h = heights[cell.width];
  return cell.zoom200 ? { width: Math.max(320, Math.round(cell.width / 2)), height: Math.round(h / 2) } : { width: cell.width, height: h };
}

/**
 * Playwright context options for a cell.
 * - Touch: `hasTouch`, plus `isMobile` up to 768 px wide (phones/tablets get the mobile viewport behaviour; `hover: none`
 *   and `pointer: coarse` follow from touch emulation, which `run.spec.ts` checks and records).
 * - 200 % zoom: Chromium has no browser-zoom option for a context, and `deviceScaleFactor` is not zoom. Browser zoom of 200 %
 *   lays the page out exactly as a viewport half as wide and half as tall (CSS px, media queries and `vw` units all follow),
 *   drawn at 2x density. So the zoom cells use half the CSS viewport (not below 320 px, the WCAG reflow width) at
 *   deviceScaleFactor 2. Text-only zoom and the browser UI are not covered.
 * - Screenshot cells use deviceScaleFactor 2.
 */
export function contextOptions(cell: AuditCell) {
  return {
    viewport: viewportOf(cell),
    deviceScaleFactor: cell.zoom200 || cell.screenshots ? 2 : 1,
    hasTouch: cell.touch,
    isMobile: cell.touch && cell.width <= 768,
    reducedMotion: cell.reducedMotion ? ("reduce" as const) : ("no-preference" as const),
    forcedColors: cell.forcedColors ? ("active" as const) : ("none" as const),
    colorScheme: "light" as const,
    locale: "en-US",
  };
}
