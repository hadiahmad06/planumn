import { describe, expect, it } from "vitest";
import { pickCourses, placeCourses, type AutofillCourse } from "./autofill";
import { createEmptyPlan } from "./plan";
import { addCourse, addPriorCredit } from "./planOps";
import type { CreditConstraint } from "./creditConstraints";
import { evaluateProgram, type CoursesRule, type Program, type Rule } from "./requirements";

/** Autofill fixes #182-#185 (Hadi's Claude, 2026-12-09). Ported from the QA pass 4 repros. */
const opt = (courseId: number) => ({ groupId: String(courseId), courseId, code: null, title: null, credits: null, rows: [] });
const courses = (id: string, ids: number[][], minCourses: number, minCredits = 0): CoursesRule => ({
  kind: "courses",
  id,
  name: id,
  notes: null,
  choices: ids.map((options) => ({ options: options.map(opt) })),
  minCourses,
  minCredits,
});
const program = (name: string, reqs: [string, Rule][]): Program => ({
  id: name,
  name,
  type: "Major",
  requirements: reqs.map(([rid, rule]) => ({ id: rid, name: rid, notes: null, rules: [rule] })),
});

const FS = ["1179", "1183", "1189", "1193", "1199", "1203"];
const catalog: Record<number, AutofillCourse> = {
  1: { id: 1, code: "CSCI 1933", dept: "CSCI", credits: 4, termsOffered: FS, prereqText: null },
  2: { id: 2, code: "CSCI 3081W", dept: "CSCI", credits: 4, termsOffered: FS, prereqText: "CSCI 1933" },
  3: { id: 3, code: "CSCI 3001", dept: "CSCI", credits: 3, termsOffered: FS, prereqText: null },
  4: { id: 4, code: "CSCI 2011", dept: "CSCI", credits: 3, termsOffered: FS, prereqText: null },
  // Fall-only, so the first year-one fall is the only year-one term it could use.
  6: { id: 6, code: "CSCI 2021", dept: "CSCI", credits: 2, termsOffered: FS, prereqText: null },
  5: { id: 5, code: "CSCI 3002", dept: "CSCI", credits: 3, termsOffered: ["1179", "1189", "1199"], prereqText: null },
};
const course = (id: number) => catalog[id];
const NOW = new Date(2026, 3, 1); // plan starts Fall 2026 (1269); first academic year 2026-27

describe("autofill fixes", () => {
  it("#182: heldUpperDivision only when the year-one rule actually delayed the course", () => {
    // CSCI 1933 is planned in Fall 2027, so CSCI 3081W can't go before Spring 2028 with or without the rule.
    const plan = addCourse(createEmptyPlan(NOW), "1279", 1);
    const picks = [{ courseId: 2, reasons: ["core"] }];
    const on = placeCourses({ plan, picks, course, now: NOW });
    const off = placeCourses({ plan, picks, course, now: NOW, holdUpperDivision: false });
    expect(on.placements[0].term).toBe("1283");
    expect(off.placements[0].term).toBe("1283");
    expect(on.placements[0].heldUpperDivision).toBeUndefined();
  });

  it("#182: still labels a course the rule did move", () => {
    const plan = createEmptyPlan(NOW);
    const picks = [{ courseId: 3, reasons: ["elective"] }];
    const on = placeCourses({ plan, picks, course, now: NOW });
    const off = placeCourses({ plan, picks, course, now: NOW, holdUpperDivision: false });
    expect(off.placements[0].term).toBe("1269");
    expect(Number(on.placements[0].term)).toBeGreaterThanOrEqual(1273);
    expect(on.placements[0].heldUpperDivision).toBe(true);
  });

  it("#183: with a prior-credit bucket, 3xxx+ courses stay out of the first real year", () => {
    const plan = addPriorCredit(createEmptyPlan(NOW)); // Summer 2026 (1265), academic year 2025-26
    expect(plan.semesters[0].index).toBe("1265");
    const r = placeCourses({ plan, picks: [{ courseId: 3, reasons: ["elective"] }], course, now: NOW });
    expect(Number(r.placements[0].term)).toBeGreaterThanOrEqual(1273);
    expect(r.placements[0].heldUpperDivision).toBe(true);
  });

  it("#184: an anyOf with a leading 0-unit branch picks for the required branch", () => {
    const any: Rule = { kind: "anyOf", id: "x", name: "x", notes: null, children: [courses("optional", [[4]], 0), courses("required", [[3]], 1)] };
    const res = evaluateProgram(program("P", [["any", any]]), []);
    expect(res.requirements[0].satisfied).toBe(false);
    const { picks, skipped } = pickCourses([res], new Set());
    expect(picks.map((p) => p.courseId)).toEqual([3]);
    expect(skipped).toEqual([]);
  });

  it("#185: reasons name the program when several are audited, and same-named requirements stay distinct", () => {
    const a = program("Major A", [["Electives", courses("e1", [[3]], 1)]]);
    const b = program("Minor B", [["Electives", courses("e2", [[3]], 1)]]);
    const { picks } = pickCourses([evaluateProgram(a, []), evaluateProgram(b, [])], new Set());
    expect(picks).toEqual([{ courseId: 3, reasons: ["Major A: Electives", "Minor B: Electives"] }]);
  });

  it("#185: a single program keeps the bare requirement name", () => {
    const a = program("Major A", [["Electives", courses("e1", [[3]], 1)]]);
    const { picks } = pickCourses([evaluateProgram(a, [])], new Set());
    expect(picks).toEqual([{ courseId: 3, reasons: ["Electives"] }]);
  });

  describe("#221: counted catalog-text credit constraints", () => {
    const total = (credits: number): CreditConstraint => ({ kind: "total", credits, source: "override", sentence: "test" });
    const maxOf = (credits: number, scope: string): CreditConstraint => ({ kind: "max", credits, scope, source: "override", sentence: "test" });
    const credits = (id: number) => catalog[id]?.credits;
    const audit = (ids: number[]) => ids.map((courseId) => ({ courseId, credits: catalog[courseId].credits }));
    const run = (rule: Rule, planned: number[] = [], known: (id: number) => number | undefined = credits) => {
      const prog = program("P", [["Electives", rule]]);
      const res = evaluateProgram(prog, audit(planned), { catalogText: "count" });
      const out = pickCourses([res], new Set(planned), known);
      const after = evaluateProgram(prog, audit([...planned, ...out.picks.map((p) => p.courseId)]), { catalogText: "count" });
      return { ...out, ids: out.picks.map((p) => p.courseId), satisfied: after.requirements[0].satisfied };
    };

    it("keeps picking open choices until a total is reached", () => {
      // CSCI 1933 (4), 3081W (4), 3001 (3), 2011 (3): the one-course minimum alone leaves 4 of 12 credits.
      const rule: CoursesRule = { ...courses("e", [[1], [2], [3], [4]], 1), constraints: [total(12)] };
      const r = run(rule);
      expect(r.skipped).toEqual([]);
      expect(r.ids).toEqual([1, 2, 3, 4]);
      expect(r.satisfied).toBe(true);
    });

    it("reports a total the open choices can't reach in skipped", () => {
      const rule: CoursesRule = { ...courses("e", [[1], [2], [3], [4]], 1), constraints: [total(20)] };
      const r = run(rule);
      expect(r.skipped).toEqual(["Electives"]);
      expect(r.satisfied).toBe(false);
    });

    it("never picks past a max cap", () => {
      // The total (11) needs 3 + 4 + 4; "capA" allows 4 credits, so only one of its two 3-credit courses.
      const a: CoursesRule = courses("capA", [[3], [4]], 0);
      const b = courses("b", [[1], [2]], 1);
      const all: Rule = { kind: "allOf", id: "all", name: "all", notes: null, children: [a, b], constraints: [total(11), maxOf(4, "capA")] };
      const r = run(all);
      expect(r.ids.filter((id) => id === 3 || id === 4)).toHaveLength(1);
      expect(r.skipped).toEqual([]);
      expect(r.satisfied).toBe(true);
    });

    it("skips a total that only the capped part could still add to", () => {
      const a: CoursesRule = courses("capA", [[3], [4]], 0);
      const b = courses("b", [[1]], 1);
      const all: Rule = { kind: "allOf", id: "all", name: "all", notes: null, children: [a, b], constraints: [total(11), maxOf(4, "capA")] };
      const r = run(all); // 4 (b) + 3 (one capA) = 7 of 11
      expect(r.ids.filter((id) => id === 3 || id === 4)).toHaveLength(1);
      expect(r.skipped).toEqual(["Electives"]);
    });

    it("doesn't turn a candidate down on a guess of its unknown credits", () => {
      // CSCI 2021 really has 2 credits, which fits capA (2); the 3-credit guess wouldn't. The UI hasn't fetched it yet.
      const a: CoursesRule = courses("capA", [[6]], 0);
      const all: Rule = { kind: "allOf", id: "all", name: "all", notes: null, children: [a, courses("b", [[1]], 1)], constraints: [total(6), maxOf(2, "capA")] };
      const guessed = run(all, [], (id) => (id === 6 ? undefined : credits(id)));
      expect(guessed.ids).toContain(6);
      expect(guessed.skipped).toEqual([]);
      // Once its credits load, the same picks stand and the requirement is met.
      const known = run(all);
      expect(known.ids).toEqual(guessed.ids);
      expect(known.satisfied).toBe(true);
    });

    it("adds nothing to a max that is already exceeded", () => {
      // CSCI 3001 + 2011 (6 credits) already pass an unscoped "up to 4"; more credit from this list would add to it.
      const unscopedMax: CreditConstraint = { kind: "max", credits: 4, source: "override", sentence: "test" };
      const rule: CoursesRule = { ...courses("e", [[3], [4], [1], [2]], 0), constraints: [total(12), unscopedMax] };
      const r = run(rule, [3, 4]);
      expect(r.ids).toEqual([]);
      expect(r.skipped).toEqual(["Electives"]);
    });

    it("ignores readings in a program that only shows them", () => {
      const prog = program("P", [["Electives", { ...courses("e", [[1], [2], [3]], 1), constraints: [total(12)] }]]);
      const { picks, skipped } = pickCourses([evaluateProgram(prog, [], { catalogText: "show" })], new Set(), credits);
      expect(picks.map((p) => p.courseId)).toEqual([1]);
      expect(skipped).toEqual([]);
    });
  });
});
