import type { CourseId } from "./course";
import { plural } from "./plural";
import { limitedHistoryLabel, offeringHistory } from "./health";
import type { Plan } from "./plan";
import { compareTerms, nextTerm, previousTerm, seasonOf, type Season, type TermCode } from "./terms";

/**
 * ‹ › move arrows on planned courses (Hadi, 2026-10-27). Written by Hadi's Claude.
 *
 * Moving a course one step earlier or later snaps to the nearest term where it is historically offered:
 * a fall-only course goes Fall 2026 → Fall 2027, never to a spring. Terms in hidden seasons, leave-of-
 * absence semesters and terms that already hold the course are skipped. Moves stay within the plan's
 * first and last semester (add a year to go further). With too little offering history, every season
 * counts, and the caller says so.
 *
 * L12 (Hadi's Claude): a limited history (1–2 recorded terms) also allows every season. One or two
 * terms can't show that a course skips a season, and snapping on them would jump over terms the course
 * may well run in (a new course seen once in Fall would skip every Spring). The label names what was
 * seen instead, so the student can choose.
 */
export interface SnapTarget {
  term: TermCode;
  /** False when the course's offering pattern is unknown, so any season was allowed. */
  offeringKnown: boolean;
  /** Set for a limited history: "limited history (2 terms): seen in Fall". */
  limitedNote?: string;
  /** The same, short enough for a menu item: "seen Fall, Spring (2 terms, a guess)". */
  limitedShort?: string;
}

export function snapMove(
  plan: Plan,
  from: TermCode,
  courseId: CourseId,
  direction: "earlier" | "later",
  termsOffered: string[] | undefined,
  hiddenSeasons: readonly Season[] = [],
): SnapTarget | null {
  // B18 (Ishaan's Claude): the AP / IB / transfer credit bucket is not a term to move courses into.
  if (plan.semesters.find((s) => s.index === from)?.kind === "prior") return null;
  const terms = plan.semesters.filter((s) => s.kind !== "prior").map((s) => s.index).sort(compareTerms);
  if (terms.length === 0) return null;
  const [first, last] = [terms[0], terms[terms.length - 1]];
  const offering = offeringHistory(termsOffered ?? []);
  const seasons: Season[] | null = offering.known ? offering.seasons : null;
  const step = direction === "later" ? nextTerm : previousTerm;

  for (let t = step(from); compareTerms(t, first) >= 0 && compareTerms(t, last) <= 0; t = step(t)) {
    const season = seasonOf(t);
    if (hiddenSeasons.includes(season)) continue;
    if (seasons && !seasons.includes(season)) continue;
    const semester = plan.semesters.find((s) => s.index === t);
    if (semester?.kind === "leave") continue;
    if (semester?.courses.some((c) => c.id === courseId)) continue;
    if (offering.limited) {
      const seen = offering.seasons.map((x) => x[0].toUpperCase() + x.slice(1)).join(", ");
      const n = offering.termCount;
      return {
        term: t,
        offeringKnown: false,
        limitedNote: `${limitedHistoryLabel(offering)}: seen in ${seen}`,
        limitedShort: `seen ${seen} (${plural(n, "term")}, a guess)`,
      };
    }
    return { term: t, offeringKnown: seasons !== null };
  }
  return null;
}
