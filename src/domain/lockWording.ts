import type { Semester } from "./plan";
import { currentTerm } from "./health";
import { compareTerms, type TermCode } from "./terms";

/**
 * What a "locked" course means depends on when its semester is (Hadi, 2026-12-14: "courses in the spring 2027
 * semester are marked as 'taken'"). The data is the same `lock: "locked"` everywhere; only the wording changes.
 * Written by Hadi's Claude.
 */
export type LockPhase = "taken" | "in-progress" | "registered";

/** Past terms (and the prior-credit semester) are taken, the current term is in progress, later ones registered. */
export function lockPhase(term: TermCode, now: Date, kind?: Semester["kind"]): LockPhase {
  if (kind === "prior") return "taken";
  const c = compareTerms(term, currentTerm(now));
  return c < 0 ? "taken" : c === 0 ? "in-progress" : "registered";
}

/** A course in several semesters: the latest one decides (a course registered for next term is not yet "taken"). */
export function lockPhaseForSemesters(semesters: Pick<Semester, "index" | "kind">[], now: Date): LockPhase {
  const order: LockPhase[] = ["taken", "in-progress", "registered"];
  return semesters.reduce<LockPhase>((latest, s) => {
    const p = lockPhase(s.index, now, s.kind);
    return order.indexOf(p) > order.indexOf(latest) ? p : latest;
  }, "taken");
}

const WORD: Record<LockPhase, string> = { taken: "taken", "in-progress": "in progress", registered: "registered" };

export function lockWording(phase: LockPhase) {
  const w = WORD[phase];
  return {
    /** Pressed toggle, e.g. "Locked (taken)". */
    locked: `Locked (${w})`,
    /** Unpressed toggle and menu item, e.g. "Lock as taken". */
    lock: `Lock as ${w}`,
    /** Registration checklist note. */
    note: phase === "taken" ? "Marked as already taken" : `Marked as ${w}`,
  };
}
