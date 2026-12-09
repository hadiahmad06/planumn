import { describe, expect, it } from "vitest";
import { pickCourses, placeCourses, type AutofillCourse } from "./autofill";
import { createEmptyPlan } from "./plan";
import { addCourse, addPriorCredit } from "./planOps";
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
});
