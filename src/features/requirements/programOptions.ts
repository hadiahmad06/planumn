import options from "./programOptions.json";

/**
 * Undergraduate majors and minors (CourseDog program group ids), from the 2026 AI_Advisor branch's
 * programOptions.json filtered to B.* degrees and minors.
 */
export interface ProgramOption {
  id: string;
  name: string;
}

export const PROGRAM_OPTIONS: ProgramOption[] = options;
const byId = new Map(PROGRAM_OPTIONS.map((o) => [o.id, o]));

export function programName(id: string): string {
  return byId.get(id)?.name ?? id;
}

/**
 * #150: ids ending `MING<nn>` are CourseDog's *graduate* minors (career "Graduate"); undergraduate minors end `MIN<nn>`.
 * The 2026 list kept both, so e.g. "Computer Science Minor" appeared twice with no way to tell them apart.
 * The picker and the minor finder are for undergraduates, so they skip graduate minors. Saved plans and APAS
 * mapping still resolve the ids through PROGRAM_OPTIONS. (Hadi's Claude; docs/agent/heuristics.md)
 */
export function isGraduateMinorId(id: string): boolean {
  return /MING\d+$/.test(id);
}

export const UNDERGRAD_PROGRAM_OPTIONS: ProgramOption[] = PROGRAM_OPTIONS.filter((o) => !isGraduateMinorId(o.id));

export function searchPrograms(query: string, limit = 40): ProgramOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? UNDERGRAD_PROGRAM_OPTIONS.filter((o) => words.every((w) => o.name.toLowerCase().includes(w))) : UNDERGRAD_PROGRAM_OPTIONS;
  return hits.slice(0, limit);
}
