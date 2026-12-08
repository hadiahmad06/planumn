import { equivalentCodes, type CourseId, type CreditRange } from "./course.ts";
import { patternMatches, type CoursePattern, type PatternMatch } from "./coursePatterns.ts";
import { countsCatalogText } from "./catalogTextCounting.ts";
import { constraintProgress, findPart, type ConstraintCap, type ConstraintPart, type ConstraintProgress, type CreditConstraint, type ListedCourse } from "./creditConstraints.ts";

/**
 * Program requirements, normalized from UMN's CourseDog catalog (src/server/programs/normalize.ts),
 * and the evaluator that checks a plan against them.
 *
 * Vocabulary (from the 2026 CONTEXT.md): a **program** has **requirements** (CourseDog "ReqGroup"),
 * each made of **rules**. A course rule lists **choices**; a choice is satisfied by any one of its
 * **options** (e.g. "CSCI 1933 or CSCI 1933H").
 */

/** One data/catalog.db row of a CourseDog course group (L11). */
export interface CatalogRow {
  courseId: CourseId;
  /** "ENGW 1102W" */
  code: string;
  title: string;
  credits: CreditRange;
}

export interface CourseOption {
  /** CourseDog course group id, e.g. "0036721". */
  groupId: string;
  /**
   * The suggested catalog row (L11: the group's row with the newest offering, `rows[0]`); null = not in
   * data/catalog.db, so it can't be planned yet. `code`, `title` and `credits` describe this row, or
   * CourseDog's course when it isn't in the catalog.
   */
  courseId: CourseId | null;
  code: string | null;
  title: string | null;
  credits: CreditRange | null;
  /**
   * L11: **every** catalog row with this `groupId`, suggested row first. A renumbered course keeps its
   * CourseDog id (ENGW 1102 → 1102W, CHIC 1112 → CHLS 1112), and planning **any** of these rows satisfies
   * the option. Empty when `courseId` is null; a hand-built option (tests, the double-dip chip) may leave it
   * empty, and `optionCourseIds` then falls back to `courseId`.
   */
  rows: CatalogRow[];
}

/** L11: every catalog id that satisfies the option (all rows of its CourseDog group). */
export function optionCourseIds(o: CourseOption): CourseId[] {
  if (o.rows.length) return o.rows.map((r) => r.courseId);
  return o.courseId == null ? [] : [o.courseId];
}

/**
 * L11: build an option from a CourseDog group's catalog rows. The suggested row is the one offered most
 * recently (`lastTerm`, a term code), then the highest catalog id (the newer row); rows never offered sort last.
 */
export function optionFromRows(groupId: string, rows: (CatalogRow & { lastTerm: string | null })[]): CourseOption {
  const sorted = [...rows].sort((a, b) => (b.lastTerm ?? "").localeCompare(a.lastTerm ?? "") || b.courseId - a.courseId);
  const first = sorted[0];
  if (!first) return { groupId, courseId: null, code: null, title: null, credits: null, rows: [] };
  return {
    groupId,
    courseId: first.courseId,
    code: first.code,
    title: first.title,
    credits: first.credits,
    rows: sorted.map(({ courseId, code, title, credits }) => ({ courseId, code, title, credits })),
  };
}

/** L11: the option as shown for one of its rows (the rail shows the row the student planned). */
export function optionAsRow(o: CourseOption, courseId: CourseId): CourseOption {
  const row = o.rows.find((r) => r.courseId === courseId);
  return row && row.courseId !== o.courseId ? { ...o, courseId: row.courseId, code: row.code, title: row.title, credits: row.credits } : o;
}

/**
 * L11: the course to suggest for each option no planned course already satisfies (its newest row), for
 * autofill and the double-dip finder. An option with any of its rows planned suggests nothing.
 */
export function suggestedCourseId(o: CourseOption, planned: ReadonlySet<CourseId>): CourseId | null {
  if (o.courseId == null || optionCourseIds(o).some((id) => planned.has(id))) return null;
  return o.courseId;
}

export interface CourseChoice {
  options: CourseOption[];
  /**
   * An AND group (CourseDog `logic: "and"` on a multi-course entry: "both 2-credit UMTMP courses"): every
   * course of the entry is required, so each becomes its own choice and they share this id. A group counts
   * toward the rule's courses and credits only when all its choices are filled (`filledChoices`); a partly
   * filled one still shows in the counts as progress but never satisfies. Absent = an ordinary choice.
   */
  group?: string;
}

interface RuleBase {
  id: string;
  name: string;
  notes: string | null;
  /**
   * C1 (Phase C): the catalog's own explanation of the rule, often the only place credit totals live
   * ("must total 23 credits… 11 must have a CSCI designator"). Shown as written.
   */
  description?: string | null;
  /**
   * C2 (Phase C): credit constraints read from the rule's catalog text or a per-program override.
   * Shown everywhere; counted toward progress, tentatively, only for APAS-checked programs
   * (`CATALOG_TEXT_COUNTED`; Hadi, 2026-11-04). Requirements holding any show ⚠ N (`catalogTextReadings`).
   */
  constraints?: CreditConstraint[];
  /**
   * C3 (Phase C): a subject-and-level pattern ("4xxx/5xxx EE, excluding EE 4981H") read from the catalog
   * text of a leaf rule that lists no courses. Shown everywhere and counted like C2: where counted, matching
   * courses join the rule's list for its own and its parents' constraints.
   */
  pattern?: CoursePattern;
}

export interface CoursesRule extends RuleBase {
  kind: "courses";
  choices: CourseChoice[];
  minCourses: number;
  minCredits: number;
  /**
   * C5 (Phase C): courses the catalog's wording requires from this list when its data says 0
   * ("Students are required to take one upper division writing intensive course within the major"). Shown
   * everywhere; counted like C2/C3, tentatively, only for APAS-checked programs (`CATALOG_TEXT_COUNTED`).
   * Only set when `minCourses` and `minCredits` are both 0.
   */
  textMinCourses?: number;
}

export interface GroupRule extends RuleBase {
  /** "numberOf" (C1): complete `count` of the children, with at least `totalCourses` courses in all. */
  kind: "anyOf" | "allOf" | "numberOf";
  children: Rule[];
  /** numberOf only: how many children (e.g. EE technical specialty areas) must be completed. */
  count?: number;
  /** numberOf only: courses needed across those children (EE: 5 courses in 4 areas). */
  totalCourses?: number;
}

export interface TextRule extends RuleBase {
  kind: "text";
  text: string;
}

export type Rule = CoursesRule | GroupRule | TextRule;

/**
 * CourseDog's `requirementLevel` (B26): "admission" = courses a college requires before a student can
 * be admitted to the major (CSE, Carlson, Nursing); "subplan" = an optional track (integrated B.S./M.S.).
 * Absent = an ordinary program requirement.
 */
export type RequirementLevel = "program" | "admission" | "subplan";

export interface Requirement {
  id: string;
  name: string;
  notes: string | null;
  rules: Rule[];
  level?: RequirementLevel;
  /** C2: constraints read from the requirement's own notes ("Take 12 credits from the lists below"). Shown, and counted like a rule's. */
  constraints?: CreditConstraint[];
}

export interface Program {
  /** CourseDog program group id, stored in `Plan.programs`. */
  id: string;
  name: string;
  /** "Major", "Minor", ... */
  type: string;
  /**
   * B17: the program's page on UMN's sample-plan site (sampleplan.umn.edu), from the catalog's own
   * "sample plan link" field. Absent when the catalog has none. planu.mn doesn't copy the plan itself.
   */
  samplePlanUrl?: string;
  requirements: Requirement[];
  /** B26: the catalog's own "Program Admission Requirements" text (GPA rules, deadlines), as plain text. */
  admissionNotes?: string | null;
  /** B26: https links in that text (the college's application page, the technical GPA page). */
  admissionLinks?: { label: string; url: string }[];
}

// ---------------------------------------------------------------------------
// Evaluation

export interface PlannedForAudit {
  courseId: CourseId;
  /** Credits counted toward credit minimums (the course's minimum credits). */
  credits: number;
  /** C3: "EE 4111", to match catalog-text patterns. Optional; without it no pattern matches the course. */
  code?: string | null;
}

export interface RuleResult {
  rule: Rule;
  satisfied: boolean;
  /** Rules with nothing required (e.g. "up to 22 elective credits") count 0 units. */
  units: number;
  filled: number;
  /** courses rules only */
  coursesCount?: number;
  credits?: number;
  /**
   * courses rules only: like `coursesCount`/`credits` but counting only whole AND groups (`filledChoices`),
   * i.e. what `satisfied` is judged on. Use these, not the progress counts, to decide how much a rule still needs.
   */
  countedCourses?: number;
  countedCredits?: number;
  /** courses rules only: for each choice, the planned course satisfying it (or null). */
  choiceMatches?: (CourseId | null)[];
  /** numberOf only: children covered, each by a different planned course. */
  areas?: number;
  children?: RuleResult[];
  /** C2: planned credits against `rule.constraints`. Changes `satisfied`/`units`/`filled` only when `catalogTextCounted`. */
  constraints?: ConstraintProgress[];
  /** C3: planned courses matching `rule.pattern`. Count toward constraints only when `catalogTextCounted`. */
  patternMatches?: PatternMatch[];
  /** This rule's C2/C3 readings count toward progress (APAS-checked programs by default, tentatively; see `EvaluateOptions`). */
  catalogTextCounted?: true;
}

export interface RequirementResult {
  requirement: Requirement;
  satisfied: boolean;
  units: number;
  filled: number;
  rules: RuleResult[];
  /** Every planned course that counts toward this requirement. */
  courseIds: CourseId[];
  /** C2: planned credits against `requirement.constraints`. Counted only when `catalogTextCounted`. */
  constraints?: ConstraintProgress[];
  catalogTextCounted?: true;
}

/**
 * Assign planned courses to choices (each course fills at most one choice) maximizing first the number
 * of filled choices, then their credits. The sets of courses that can be matched to distinct choices
 * form a transversal matroid, so adding courses greedily by descending credits, each via an augmenting
 * path (Kuhn), yields a maximum matching whose credit total is also maximal.
 */
function matchChoices(choices: CourseChoice[], planned: PlannedForAudit[]): (CourseId | null)[] {
  const choicesOf = new Map<CourseId, number[]>();
  choices.forEach((choice, i) => {
    for (const id of choice.options.flatMap(optionCourseIds)) {
      const list = choicesOf.get(id) ?? [];
      if (!list.includes(i)) choicesOf.set(id, [...list, i]);
    }
  });
  const holder: (CourseId | null)[] = choices.map(() => null); // choice → course
  const tryPlace = (course: CourseId, seen: Set<number>): boolean => {
    for (const choice of choicesOf.get(course) ?? []) {
      if (seen.has(choice)) continue;
      seen.add(choice);
      const current = holder[choice];
      if (current === null || tryPlace(current, seen)) {
        holder[choice] = course;
        return true;
      }
    }
    return false;
  };
  const unique = [...new Map(planned.map((p) => [p.courseId, p])).values()];
  for (const p of unique.sort((a, b) => b.credits - a.credits)) tryPlace(p.courseId, new Set());
  return holder;
}

/** The matches of choices that count: an AND-group choice only when every choice of its group is filled. */
function filledChoices(choices: CourseChoice[], matches: (CourseId | null)[]): (CourseId | null)[] {
  const open = new Set(choices.flatMap((c, i) => (c.group && matches[i] == null ? [c.group] : [])));
  return matches.map((m, i) => (choices[i].group && open.has(choices[i].group!) ? null : m));
}

function evaluateCourses(rule: CoursesRule, planned: PlannedForAudit[], count: boolean): RuleResult {
  const choiceMatches = matchChoices(rule.choices, planned);
  const tally = (ids: (CourseId | null)[]) => {
    const used = new Set(ids.filter((id): id is CourseId => id != null));
    const matched = planned.filter((p) => used.has(p.courseId));
    return { courses: matched.length, credits: matched.reduce((sum, p) => sum + p.credits, 0) };
  };
  // Shown counts include a partly filled AND group (progress); satisfaction counts only whole groups.
  const { courses: coursesCount, credits } = tally(choiceMatches);
  const whole = tally(filledChoices(rule.choices, choiceMatches));
  const minCourses = rule.minCourses || (count ? (rule.textMinCourses ?? 0) : 0);
  const required = minCourses > 0 || rule.minCredits > 0;
  const satisfied = whole.courses >= minCourses && whole.credits >= rule.minCredits;
  return {
    rule,
    satisfied,
    units: required ? 1 : 0,
    filled: required && satisfied ? 1 : 0,
    coursesCount,
    credits,
    countedCourses: whole.courses,
    countedCredits: whole.credits,
    choiceMatches,
  };
}

/** Every course option under these rules (L11). */
export function optionsOf(rules: Rule[]): CourseOption[] {
  return rules.flatMap((r) =>
    r.kind === "courses" ? r.choices.flatMap((c) => c.options) : r.kind === "text" ? [] : optionsOf(r.children),
  );
}

/**
 * L11 review fix (#116): one course, counted once. When a student plans two catalog rows of one CourseDog
 * group (ENGW 3102 and ENGW 3102W), only one of them is evaluated, everywhere: choices, `numberOf` areas
 * and course counts, C2 credit sums and caps, C3 pattern matches. The one kept is the planned row with the
 * most credits, then the one earlier in the option's `rows` (newest offering first). It keeps its own code,
 * so dept readings use its subject. Every planned entry of the kept row stays (a repeated course is
 * unchanged); planned courses outside shared groups pass through untouched.
 */
export function collapseSharedGroups(options: Iterable<CourseOption>, planned: PlannedForAudit[]): PlannedForAudit[] {
  const group = new Map<CourseId, { key: CourseId; rank: number }>();
  for (const o of options)
    if (o.rows.length > 1) o.rows.forEach((row, rank) => group.has(row.courseId) || group.set(row.courseId, { key: o.rows[0].courseId, rank }));
  if (group.size === 0) return planned;
  const kept = new Map<CourseId, PlannedForAudit>();
  for (const p of planned) {
    const g = group.get(p.courseId);
    if (!g) continue;
    const cur = kept.get(g.key);
    if (!cur || p.credits > cur.credits || (p.credits === cur.credits && g.rank < group.get(cur.courseId)!.rank)) kept.set(g.key, p);
  }
  return planned.filter((p) => {
    const g = group.get(p.courseId);
    return !g || kept.get(g.key)!.courseId === p.courseId;
  });
}

/** Evaluate one rule. L11: planned rows of one CourseDog group count once (`collapseSharedGroups`). */
export function evaluateRule(rule: Rule, planned: PlannedForAudit[], count = false): RuleResult {
  return evalRule(rule, collapseSharedGroups(optionsOf([rule]), planned), count);
}

function evalRule(rule: Rule, planned: PlannedForAudit[], count: boolean): RuleResult {
  const result = evaluateRuleKind(rule, planned, count);
  if (rule.pattern) result.patternMatches = patternMatches(rule.pattern, planned);
  if (count && (rule.pattern || rule.constraints?.length || (rule.kind === "courses" && rule.textMinCourses))) result.catalogTextCounted = true;
  if (!rule.constraints?.length) return result;
  const children = rule.kind === "anyOf" || rule.kind === "allOf" || rule.kind === "numberOf" ? rule.children : [];
  const constraints = progressOf(rule, [rule], children, planned, count);
  return count ? countConstraints({ ...result, constraints }) : { ...result, constraints };
}

/**
 * Counting C2 (Hadi, 2026-11-03): the checkable total, min and dept readings of a rule or requirement are
 * one more unit, filled when all are met, and the rule is satisfied only when they are. A max reading
 * never fails a rule; it caps what its part adds to totals instead. Readings planu.mn can't check
 * ("can't check") add nothing. So counting can only add a check, never mark something met.
 */
function countConstraints<T extends { satisfied: boolean; units: number; filled: number; constraints?: ConstraintProgress[] }>(r: T): T {
  const checked = (r.constraints ?? []).filter((p) => p.constraint.kind !== "max" && p.met != null);
  if (!checked.length) return r;
  const met = checked.every((p) => p.met);
  return { ...r, satisfied: (r.satisfied || r.units === 0) && met, units: r.units + 1, filled: r.filled + (met ? 1 : 0) };
}

const isGroup = (r: Rule): r is GroupRule => r.kind === "anyOf" || r.kind === "allOf" || r.kind === "numberOf";
const leavesOf = (r: Rule): Rule[] => (isGroup(r) ? r.children.flatMap(leavesOf) : [r]);

/**
 * C2: progress of `self`'s constraints (a rule's or a requirement's) over the courses `rules` list. A
 * constraint that names a part ("from the Core Department Electives") is checked against the rule among
 * `partRoots` and their descendants with that name. Max readings cap what their part adds: those of
 * `self` (named part only: an unscoped max on `self` doesn't cap its own total) and of every rule in
 * `partRoots` and below (a named part, or the rule that states the cap). A requirement's top-level rules
 * are such rules, exactly as an allOf's children are (review fix on #93). Only when counting: caps apply,
 * and a C3 pattern rule lists the planned courses that match it. Shown only, the numbers stay exactly as
 * before counting existed (uncapped, listed courses only).
 *
 * A cap limits only what its part adds (review fix on #93): a course that some list **under no cap**
 * also lists (EE 5364 in both a capped "Additional" list and the Core 4xxx/5xxx EE pattern) counts there,
 * so it keeps its credits and doesn't use up the cap. That uncapped list must lie in the scope being
 * summed: the whole rule or requirement for a total or dept reading, the part itself for a min on a part,
 * so a list outside "Core" never lifts a cap inside it (review fix on #94). A course listed only under
 * caps stays subject to every cap whose part lists it, which can undercount but never overcounts.
 */
function progressOf(
  self: { constraints?: CreditConstraint[] },
  rules: Rule[],
  partRoots: Rule[],
  planned: PlannedForAudit[],
  count: boolean,
): ConstraintProgress[] {
  const ids = (r: Rule) => new Set(listedCourses(r, planned, count).map((c) => c.courseId));
  const parts: ConstraintPart[] = [];
  const partRule = new Map<ConstraintPart, Rule>();
  const holders: { constraints?: CreditConstraint[]; rule?: Rule }[] = [{ constraints: self.constraints }];
  const visit = (r: Rule) => {
    const part: ConstraintPart = { name: r.name, courseIds: ids(r) };
    parts.push(part);
    partRule.set(part, r);
    holders.push({ constraints: r.constraints, rule: r });
    if (isGroup(r)) r.children.forEach(visit);
  };
  partRoots.forEach(visit);
  const capped: { rule: Rule; credits: number }[] = [];
  for (const { constraints, rule } of count ? holders : [])
    for (const c of constraints ?? []) {
      if (c.kind !== "max") continue;
      const part = c.scope ? findPart(c.scope, parts) : undefined;
      const on = part ? partRule.get(part) : c.scope ? undefined : rule;
      if (on) capped.push({ rule: on, credits: c.credits });
    }
  const underCap = new Set(capped.flatMap((c) => leavesOf(c.rule)));
  // Courses an uncapped list within `within` lists: they escape every cap when that scope is summed.
  const freeIn = (within: Rule[]) => new Set(within.flatMap(leavesOf).flatMap((leaf) => (underCap.has(leaf) ? [] : [...ids(leaf)])));
  // A min on a part frees a course only through an uncapped list inside that part (review fix on #94).
  if (capped.length) for (const part of parts) part.free = freeIn([partRule.get(part)!]);
  const caps: ConstraintCap[] = capped.map((c) => ({ courseIds: ids(c.rule), credits: c.credits }));
  return constraintProgress(self.constraints ?? [], rules.flatMap((r) => listedCourses(r, planned, count)), parts, planned, caps, freeIn(rules));
}

/** L11: every row of the option, each with its own code (CHIC 1112 and CHLS 1112 differ in subject). */
const listedRows = (o: CourseOption): ListedCourse[] =>
  o.rows.length ? o.rows.map((r) => ({ courseId: r.courseId, code: r.code })) : o.courseId == null ? [] : [{ courseId: o.courseId, code: o.code }];

function listedCourses(rule: Rule, planned: PlannedForAudit[], count: boolean): ListedCourse[] {
  const matched = count && rule.pattern ? patternMatches(rule.pattern, planned).map((m) => ({ courseId: m.courseId, code: m.code })) : [];
  if (rule.kind === "courses") {
    return [...rule.choices.flatMap((c) => c.options).flatMap(listedRows), ...matched];
  }
  if (rule.kind === "text") return matched;
  return rule.children.flatMap((c) => listedCourses(c, planned, count));
}

function evaluateRuleKind(rule: Rule, planned: PlannedForAudit[], count: boolean): RuleResult {
  switch (rule.kind) {
    case "courses":
      return evaluateCourses(rule, planned, count);
    case "text":
      return { rule, satisfied: false, units: 0, filled: 0 };
    case "allOf": {
      const children = rule.children.map((c) => evalRule(c, planned, count));
      const units = children.reduce((n, c) => n + c.units, 0);
      const satisfied = children.every((c) => c.satisfied || c.units === 0);
      return { rule, satisfied, units, filled: children.reduce((n, c) => n + c.filled, 0), children };
    }
    case "numberOf":
      return evaluateNumberOf(rule, planned, count);
    case "anyOf": {
      const children = rule.children.map((c) => evalRule(c, planned, count));
      const required = children.some((c) => c.units > 0);
      const satisfied = children.some((c) => c.satisfied && c.units > 0) || !required;
      return { rule, satisfied, units: required ? 1 : 0, filled: required && satisfied ? 1 : 0, children };
    }
  }
}

/**
 * "Complete N of these" (C1). A course counts toward one child only (EE: "No double dipping among
 * technical specialty areas"), so the children covered are a matching of planned courses to children,
 * the same matching used for choices. The course total counts every planned course any child lists.
 * Children that aren't course lists count when satisfied on their own.
 */
function evaluateNumberOf(rule: GroupRule, planned: PlannedForAudit[], count: boolean): RuleResult {
  const children = rule.children.map((c) => evalRule(c, planned, count));
  const lists = rule.children.filter((c): c is CoursesRule => c.kind === "courses");
  const asChoices = lists.map((c) => ({ options: c.choices.flatMap((ch) => ch.options) }));
  const areas =
    matchChoices(asChoices, planned).filter((id) => id != null).length +
    children.filter((c) => c.rule.kind !== "courses" && c.satisfied && c.units > 0).length;
  const listed = new Set(lists.flatMap(listedCourseIds));
  const coursesCount = new Set(planned.map((p) => p.courseId).filter((id) => listed.has(id))).size;
  const needed = rule.count ?? 1;
  const satisfied = areas >= needed && coursesCount >= (rule.totalCourses ?? 0);
  return { rule, satisfied, units: 1, filled: satisfied ? 1 : 0, children, areas, coursesCount };
}

function collectCourseIds(r: RuleResult, out: Set<CourseId>) {
  r.choiceMatches?.forEach((id) => id != null && out.add(id));
  if (r.catalogTextCounted) r.patternMatches?.forEach((m) => out.add(m.courseId));
  r.children?.forEach((c) => collectCourseIds(c, out));
}

export function evaluateRequirement(requirement: Requirement, planned: PlannedForAudit[], count = false): RequirementResult {
  return evalRequirement(requirement, collapseSharedGroups(optionsOf(requirement.rules), planned), count);
}

function evalRequirement(requirement: Requirement, planned: PlannedForAudit[], count: boolean): RequirementResult {
  const rules = requirement.rules.map((r) => evalRule(r, planned, count));
  const units = rules.reduce((n, r) => n + r.units, 0);
  const ids = new Set<CourseId>();
  rules.forEach((r) => collectCourseIds(r, ids));
  const result: RequirementResult = {
    requirement,
    satisfied: units > 0 && rules.every((r) => r.satisfied || r.units === 0),
    units,
    filled: rules.reduce((n, r) => n + r.filled, 0),
    rules,
    courseIds: [...ids],
  };
  if (!requirement.constraints?.length) return result;
  const constraints = progressOf(requirement, requirement.rules, requirement.rules, planned, count);
  return count ? { ...countConstraints({ ...result, constraints }), catalogTextCounted: true } : { ...result, constraints };
}

export interface ProgramResult {
  program: Program;
  requirements: RequirementResult[];
  units: number;
  filled: number;
  /** C2/C3 readings counted toward `units`/`filled` (see `EvaluateOptions.catalogText`). */
  catalogTextCounted: boolean;
}

export interface EvaluateOptions {
  /**
   * "count": C2/C3 readings count toward progress; "show": display only, exactly as before counting
   * existed. Default: count only for APAS-checked programs (`CATALOG_TEXT_COUNTED`), and only tentatively
   * (Hadi, 2026-11-04: "make it all tentative. this is not hard "human approved" just temporary"; "only
   * count for APAS-checked programs", superseding the brief "count everywhere" reading of the same day).
   */
  catalogText?: "count" | "show";
}

/**
 * Evaluate a program. Each requirement is evaluated independently, so one course can count toward
 * several requirements (CourseDog lists e.g. CSCI 3081W in both the core and the writing-intensive
 * requirement). Within one course rule, each planned course fills at most one choice.
 */
export function evaluateProgram(program: Program, planned: PlannedForAudit[], options: EvaluateOptions = {}): ProgramResult {
  const count = options.catalogText ? options.catalogText === "count" : countsCatalogText(program.id);
  // L11: collapse once per program, so every requirement keeps the same row of a shared group.
  const collapsed = collapseSharedGroups(optionsOf(program.requirements.flatMap((r) => r.rules)), planned);
  const requirements = program.requirements.filter((r) => r.rules.length > 0).map((r) => evalRequirement(r, collapsed, count));
  return {
    program,
    requirements,
    units: requirements.reduce((n, r) => n + r.units, 0),
    filled: requirements.reduce((n, r) => n + r.filled, 0),
    catalogTextCounted: count,
  };
}

/**
 * Every catalog course id a requirement lists (for filtering and "is this course useful?"). L11: every
 * row of each option's CourseDog group, so a renumbered course's old and new codes are both listed.
 */
export function listedCourseIds(rule: Rule): CourseId[] {
  if (rule.kind === "courses") return rule.choices.flatMap((c) => c.options.flatMap(optionCourseIds));
  if (rule.kind === "text") return [];
  return rule.children.flatMap(listedCourseIds);
}

/**
 * Every catalog course any of a program's requirements lists (B11). A planned course outside this set
 * for all of a plan's programs is an **elective**: it counts toward no program requirement. Listed,
 * not matched, so a surplus course from a requirement's list (a 4th "pick 3") isn't called an elective.
 */
export function programCourseIds(program: Program): Set<CourseId> {
  return new Set(program.requirements.flatMap((r) => r.rules.flatMap(listedCourseIds)));
}

/** Every course code a program lists, including options not in the catalog (B11 honors fix) and, L11, every row's code. */
export function programCourseCodes(program: Program): Set<string> {
  const codes = (rule: Rule): string[] =>
    rule.kind === "courses"
      ? rule.choices.flatMap((c) => c.options.flatMap((o) => [...(o.code ? [o.code] : []), ...o.rows.map((r) => r.code)].map((x) => x.toUpperCase())))
      : rule.kind === "text"
        ? []
        : rule.children.flatMap(codes);
  return new Set(program.requirements.flatMap((r) => r.rules.flatMap(codes)));
}

/**
 * Does the program list this course? By catalog id, or by code with honors equivalence ("CSCI 1933H"
 * counts when only "CSCI 1933" is listed). Review fix by Ishaan's Claude on #50.
 */
export function programListsCourse(ids: ReadonlySet<CourseId>, codes: ReadonlySet<string>, courseId: CourseId, code: string | null): boolean {
  if (ids.has(courseId)) return true;
  return code !== null && equivalentCodes(code.toUpperCase()).some((c) => codes.has(c));
}
