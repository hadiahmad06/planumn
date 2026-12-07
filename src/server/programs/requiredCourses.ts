/**
 * Phase C/C5 (Hadi's Claude): "Students are required to take one upper division writing intensive course
 * within the major" sits on a CourseDog rule whose data says 0 courses and 0 credits (97 rules in 97
 * programs, 2026-12-07 report), so the rule reads as optional. This reads the course count the catalog's
 * own sentence states. Heuristic: see `docs/agent/heuristics.md`.
 */
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/**
 * "(Students) are/is required to take|complete N [words] course(s)", N a number word or digit, with the word
 * "course" within the next few words ("one Group A course", "one upper division writing intensive course").
 * Anything else ("required to take MATH 1271", "may be required") gives nothing.
 */
const REQUIRED = /\b(?:are|is)\s+required\s+to\s+(?:take|complete)\s+(one|two|three|four|five|[1-5])\s+(?:[\w-]+\s+){0,6}?courses?\b/i;

/** The number of courses a rule's text says are required, or null. The first matching sentence wins. */
export function readRequiredCourses(text: string | null | undefined): number | null {
  for (const sentence of (text ?? "").split(/(?<=[.;])\s+|\n+/)) {
    const m = REQUIRED.exec(sentence);
    if (!m) continue;
    // "required to take one X course if ..." / "unless": conditional, so not a plain requirement.
    if (/\b(?:if|unless|when|may|exempt|waive[dr]?)\b/i.test(sentence)) continue;
    const n = WORDS[m[1].toLowerCase()] ?? Number(m[1]);
    if (n > 0) return n;
  }
  return null;
}
