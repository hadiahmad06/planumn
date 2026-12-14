import type { YearGroup } from "@/domain/planOps";
import { compareTerms, type TermCode } from "@/domain/terms";

/**
 * "Hide past years" (Hadi's Claude, 2026-12-14). Display only: hidden years stay in the plan and still count
 * toward requirements and credits. A year is past when every one of its terms is before the current term.
 */
export function isPastYear(group: YearGroup, current: TermCode): boolean {
  return (
    group.semesters.length > 0 &&
    group.semesters.every((s) => compareTerms(s.index, current) < 0)
  );
}

/** Split `years` into the ones to show and the count of past years hidden (0 when the setting is off). */
export function splitPastYears(
  years: YearGroup[],
  current: TermCode,
  hidePast: boolean,
): { visible: YearGroup[]; hiddenCount: number } {
  if (!hidePast) return { visible: years, hiddenCount: 0 };
  const visible = years.filter((g) => !isPastYear(g, current));
  return { visible, hiddenCount: years.length - visible.length };
}

export const earlierYearsText = (n: number) =>
  `${n} earlier ${n === 1 ? "year" : "years"} hidden`;
