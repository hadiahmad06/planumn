import { courseLevel, equivalentCodes, type CourseId } from "./course";
import { currentTerm, limitedHistoryLabel, offeringHistory } from "./health";
import type { Plan } from "./plan";
import { checkPrereqs, parsePrereqs, type PrereqNode } from "./prereqs";
import { suggestedCourseId, type ProgramResult, type RuleResult } from "./requirements";
import { academicYear, compareTerms, seasonOf, termLabel, type Season, type TermCode } from "./terms";

/**
 * Autofill the remaining semesters (Phase B: B24). Written by Hadi's Claude.
 *
 * A *suggestion* the student reviews; nothing changes until they accept it. Two steps:
 * 1. `pickCourses`: for every unsatisfied requirement (units > 0), the listed courses still needed to
 *    meet its course and credit minimums. A course already picked for another requirement is preferred,
 *    so double-dips come first. "Any of" groups take their first workable branch; text-only rules can't
 *    be filled and are reported.
 * 2. `placeCourses`: prerequisite order first, then each course goes into the earliest future term that
 *    historically offers it (after the term in progress), has room under the credit cap, and comes after its planned prerequisites.
 *    Hidden seasons and non-regular semesters (leave, prior credit) are skipped. Prerequisites outside
 *    the plan don't block; they're noted. Upper-division (3xxx+) courses aren't suggested for the plan's
 *    first academic year, since many list "upper division standing" as text the parser can't check.
 *    L12: a course with a limited history (1–2 recorded terms) tries the terms in the seasons it was
 *    seen in first, then any other term, so it is never dropped for its season alone. Either way the
 *    placement carries a "limited history" note (`offeringNote`), since the season is a guess.
 *    Dependents (L12 review B1): a pick always goes strictly before the earliest upcoming planned course,
 *    or course placed earlier in this run, that *needs* it: that course's prerequisites (pruned as for
 *    the pick's own) are met with the pick and not without it. If no term before it fits, the pick is
 *    left unplaced with that reason instead of being placed out of prerequisite order.
 */
export interface Pick {
  courseId: CourseId;
  /** Requirement names this course is picked for. */
  reasons: string[];
}

export interface PickResult {
  picks: Pick[];
  /** Requirements autofill can't fill (text-only rules, nothing left to choose). */
  skipped: string[];
}

interface Picker {
  planned: ReadonlySet<CourseId>;
  picks: Map<CourseId, string[]>;
  credits: (id: CourseId) => number | undefined;
}

/** Fills one rule; returns false when it can't be filled from the listed courses. */
function fillRule(r: RuleResult, reason: string, p: Picker): boolean {
  const rule = r.rule;
  if (r.satisfied || r.units === 0) return true;
  if (rule.kind === "text") return false;
  if (rule.kind === "numberOf") {
    // C1: fill children until `count` of them are complete. The total-courses minimum isn't chased.
    const need = rule.count ?? 1;
    let filled = (r.children ?? []).filter((c) => c.satisfied && c.units > 0).length;
    for (const c of r.children ?? []) {
      if (filled >= need) break;
      if (!c.satisfied && c.rule.kind !== "text" && fillRule(c, reason, p)) filled++;
    }
    return filled >= need;
  }
  if (rule.kind !== "courses")
    return rule.kind === "allOf"
      ? (r.children ?? []).map((c) => fillRule(c, reason, p)).every(Boolean)
      : // An optional (0-unit) branch never satisfies the group (see evalRule), so it can't "win" here.
        (r.children ?? []).some((c) => c.units > 0 && c.rule.kind !== "text" && fillRule(c, reason, p));

  // Whole-group tally (what `satisfied` uses): a half-filled AND group must not count as done.
  let count = r.countedCourses ?? 0;
  let credits = r.countedCredits ?? 0;
  const open = rule.choices
    .map((choice, i) => ({ choice, matched: r.choiceMatches?.[i] != null }))
    .filter((c) => !c.matched)
    // L11: each option suggests its newest catalog row, and nothing when any of its rows is planned.
    .map(({ choice }) => choice.options.map((o) => suggestedCourseId(o, p.planned)).filter((id): id is CourseId => id != null))
    .filter((ids) => ids.length > 0)
    // Choices with an already-picked option first (double-dips), then catalog order.
    .sort((a, b) => Number(b.some((id) => p.picks.has(id))) - Number(a.some((id) => p.picks.has(id))));
  for (const ids of open) {
    if (count >= rule.minCourses && credits >= rule.minCredits) break;
    const id = ids.find((x) => p.picks.has(x)) ?? ids[0];
    const reasons = p.picks.get(id) ?? [];
    if (!reasons.includes(reason)) reasons.push(reason);
    p.picks.set(id, reasons);
    count++;
    credits += p.credits(id) ?? 3;
  }
  return count >= rule.minCourses && credits >= rule.minCredits;
}

export function pickCourses(results: ProgramResult[], planned: ReadonlySet<CourseId>, credits: (id: CourseId) => number | undefined = () => undefined): PickResult {
  const p: Picker = { planned, picks: new Map(), credits };
  const skipped: string[] = [];
  for (const program of results)
    for (const req of program.requirements) {
      if (req.satisfied || req.units === 0) continue;
      // The program name is added when several are audited, for reasons and `skipped` alike (#185).
      const label = results.length > 1 ? `${program.program.name}: ${req.requirement.name}` : req.requirement.name;
      const ok = req.rules.map((r) => fillRule(r, label, p)).every(Boolean);
      if (!ok) skipped.push(label);
    }
  return { picks: [...p.picks].map(([courseId, reasons]) => ({ courseId, reasons })), skipped };
}

export interface AutofillCourse {
  id: CourseId;
  code: string;
  dept: string;
  /** Minimum credits. */
  credits: number;
  termsOffered: string[];
  prereqText: string | null;
}

export interface Placement {
  courseId: CourseId;
  term: TermCode;
  reasons: string[];
  /** Prerequisites that aren't anywhere in the plan, e.g. "MATH 1271". */
  note?: string;
  /** The year-one rule moved it later than it could otherwise go. */
  heldUpperDivision?: boolean;
  /** L12: the season is a guess from a limited history, e.g. "limited history (1 term): seen in Fall". */
  offeringNote?: string;
}

export interface PlaceResult {
  placements: Placement[];
  unplaced: { courseId: CourseId; reasons: string[]; why: string }[];
}

export interface PlaceInput {
  plan: Plan;
  picks: Pick[];
  course: (id: CourseId) => AutofillCourse | undefined;
  hiddenSeasons?: readonly Season[];
  maxCredits?: number;
  /** Summer terms are skipped unless asked for (few students take a full load in summer). */
  useSummer?: boolean;
  /** Heuristic (docs/agent/heuristics.md): keep 3xxx+ courses out of the plan's first year. Default on. */
  holdUpperDivision?: boolean;
  now?: Date;
}

/**
 * In an "or" with an option that's in the plan (or picked), drop the options that aren't: the student
 * is taking that one, so the course must wait for it instead of counting an outside alternative.
 */
function prune(n: PrereqNode, relevant: (code: string) => boolean): PrereqNode {
  if (n.kind === "course" || n.kind === "other") return n;
  const children = n.children.map((c) => prune(c, relevant));
  const has = (c: PrereqNode): boolean => (c.kind === "course" ? relevant(c.code) : c.kind !== "other" && c.children.some(has));
  if (n.kind === "or" && children.some(has)) return { kind: "or", children: children.filter(has) };
  return { kind: n.kind, children };
}

const SEASON_LABEL: Record<Season, string> = { fall: "Fall", spring: "Spring", summer: "Summer" };

export function placeCourses({ plan, picks, course, hiddenSeasons = [], maxCredits = 15, useSummer = false, holdUpperDivision = true, now = new Date() }: PlaceInput): PlaceResult {
  const from = currentTerm(now);
  const semesters = [...plan.semesters].sort((a, b) => compareTerms(a.index, b.index));
  const load = new Map(semesters.map((s) => [s.index, s.courses.reduce((n, c) => n + (course(c.id)?.credits ?? 3), 0) + (s.placeholders ?? []).reduce((n, p) => n + p.credits, 0)]));
  const terms = semesters
    .filter((s) => compareTerms(s.index, from) > 0 && !hiddenSeasons.includes(seasonOf(s.index)) && (useSummer || seasonOf(s.index) !== "summer") && (s.kind === undefined || s.kind === "abroad" || s.kind === "coop"))
    .map((s) => s.index);

  // Where each code is (or will be) taken: planned courses now, placements as they're made.
  const codeTerm = new Map<string, TermCode>();
  for (const s of semesters) for (const c of s.courses) for (const code of equivalentCodes(course(c.id)?.code ?? "")) if (code && !codeTerm.has(code)) codeTerm.set(code, s.index);
  const pickedCodes = new Set(picks.flatMap((p) => equivalentCodes(course(p.courseId)?.code ?? "")));

  // Prerequisite depth among the picks, so a course is placed after the picks it needs.
  const prereqCodes = (c: AutofillCourse | undefined) => {
    const node = c?.prereqText ? parsePrereqs(c.prereqText, c.dept) : null;
    const codes: string[] = [];
    const walk = (n: typeof node) => n && (n.kind === "course" ? codes.push(n.code) : n.kind !== "other" && n.children.forEach(walk));
    walk(node);
    return codes;
  };
  const byCode = new Map(picks.map((p) => [course(p.courseId)?.code ?? "", p.courseId]));
  const depth = new Map<CourseId, number>();
  const depthOf = (id: CourseId, seen = new Set<CourseId>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(0, ...prereqCodes(course(id)).map((code) => byCode.get(code)).filter((x): x is CourseId => x != null).map((x) => depthOf(x, seen) + 1));
    depth.set(id, d);
    return d;
  };
  const ordered = [...picks].sort(
    (a, b) => depthOf(a.courseId) - depthOf(b.courseId) || (course(a.courseId)?.code ?? "").localeCompare(course(b.courseId)?.code ?? ""),
  );

  // Courses that may need a pick: upcoming planned ones now, placements as they're made.
  const dependents: { code: string; term: TermCode; node: PrereqNode }[] = [];
  const addDependent = (c: AutofillCourse | undefined, term: TermCode) => {
    const node = c?.prereqText ? parsePrereqs(c.prereqText, c.dept) : null;
    if (c && node) dependents.push({ code: c.code, term, node });
  };
  for (const s of semesters) if (compareTerms(s.index, from) > 0) for (const pc of s.courses) addDependent(course(pc.id), s.index);
  const inPlanOrPicked = (code: string) => codeTerm.has(code) || pickedCodes.has(code);
  /** The earliest dependent that needs this course (met with it, not without it), or null. */
  const neededBy = (c: AutofillCourse) => {
    const mine = new Set(equivalentCodes(c.code));
    let first: (typeof dependents)[number] | null = null;
    for (const d of dependents) {
      if (mine.has(d.code) || (first && compareTerms(d.term, first.term) >= 0)) continue;
      const node = prune(d.node, inPlanOrPicked);
      // Other codes: planned before the dependent, or picked / outside the plan (as for a pick's own check).
      const met = (withPick: boolean) =>
        checkPrereqs(node, (code) => {
          if (mine.has(code)) return withPick;
          const at = codeTerm.get(code);
          return at !== undefined ? compareTerms(at, d.term) < 0 : true;
        }).met;
      if (met(true) && !met(false)) first = d;
    }
    return first;
  };

  const placements: Placement[] = [];
  const unplaced: PlaceResult["unplaced"] = [];
  for (const pick of ordered) {
    const c = course(pick.courseId);
    if (!c) {
      unplaced.push({ ...pick, why: "Not in the course data" });
      continue;
    }
    const offering = offeringHistory(c.termsOffered);
    const parsed = c.prereqText ? parsePrereqs(c.prereqText, c.dept) : null;
    const node = parsed && prune(parsed, (code) => codeTerm.has(code) || pickedCodes.has(code));
    const bound = neededBy(c);
    let blocked = "No room under the credit limit in the remaining terms";
    let placed = false;
    const upper = holdUpperDivision && courseLevel(c.code.split(" ")[1] ?? "") >= 3000;
    let held = false;
    // The first real semester's academic year; a prior-credit bucket sits before the plan (#183).
    const firstYear = semesters.find((s) => s.kind !== "prior");
    // L12: a limited history prefers the seasons seen, then falls back to the rest (in term order).
    // Every term tried is before the earliest dependent that needs it (B1).
    const allowed = bound ? terms.filter((t) => compareTerms(t, bound.term) < 0) : terms;
    const seen = offering.limited ? offering.seasons : null;
    const tryTerms = seen ? [...allowed.filter((t) => seen.includes(seasonOf(t))), ...allowed.filter((t) => !seen.includes(seasonOf(t)))] : allowed;
    for (const t of tryTerms) {
      if (offering.known && !offering.seasons.includes(seasonOf(t))) {
        blocked = "Not historically offered in the remaining terms";
        continue;
      }
      // Prerequisites that are in the plan (or picked) must come earlier; ones outside it don't block.
      const earlier = (code: string) => {
        const at = codeTerm.get(code);
        return at !== undefined ? compareTerms(at, t) < 0 : !pickedCodes.has(code);
      };
      if (node && !checkPrereqs(node, earlier).met) {
        blocked = "Its prerequisites can't fit before the last term";
        continue;
      }
      if ((load.get(t) ?? 0) + c.credits > maxCredits) continue;
      // Last, so "held" means the rule alone moved it: every other check passed for this term (#182).
      if (upper && firstYear && academicYear(t) === academicYear(firstYear.index)) {
        held = true;
        continue;
      }
      load.set(t, (load.get(t) ?? 0) + c.credits);
      for (const code of equivalentCodes(c.code)) codeTerm.set(code, t);
      const strict = node ? checkPrereqs(node, (code) => (codeTerm.get(code) !== undefined ? compareTerms(codeTerm.get(code)!, t) < 0 : false)) : null;
      placements.push({
        ...pick,
        term: t,
        ...(strict && !strict.met && !strict.hasOtherPaths ? { note: `Needs ${strict.missing}` } : {}),
        ...(held ? { heldUpperDivision: true } : {}),
        ...(offering.limited
          ? { offeringNote: `${limitedHistoryLabel(offering)}: ${offering.seasons.includes(seasonOf(t)) ? "seen" : "not seen"} in ${SEASON_LABEL[seasonOf(t)]}, a guess` }
          : {}),
      });
      addDependent(c, t);
      placed = true;
      break;
    }
    // With a dependent bound, that's the reason to show: the student can move the dependent later.
    if (!placed) unplaced.push({ ...pick, why: bound ? `Can't fit before ${bound.code} (${termLabel(bound.term)}), which needs it` : blocked });
  }
  return { placements, unplaced };
}
