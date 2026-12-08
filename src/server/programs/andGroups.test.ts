import { describe, expect, it } from "vitest";
import { evaluateRule, type CoursesRule, type PlannedForAudit, type Program } from "@/domain/requirements";
import { catalogOption, findCourseIdsByCode, findCourseRowsByGroupIds, getCourses } from "@/server/catalog/courses";
import eeFixture from "./__fixtures__/ee-bee.json";
import { collectGroupIds, normalizeProgram, pickCurrentVersion, type RawProgram } from "./normalize";

/**
 * #179 (Hadi's Claude): CourseDog `logic: "and"` on a multi-course entry means every course is required.
 * EE B.E.E. "Multivariable Calculus" reads "one 4-cr MATH course OR BOTH 2-cr UMTMP courses". Real CourseDog
 * program (fixture) resolved against data/catalog.db.
 */
async function eeProgram(): Promise<Program> {
  const raw = pickCurrentVersion(eeFixture as unknown as Record<string, RawProgram>)!;
  const rows = await findCourseRowsByGroupIds(collectGroupIds(raw));
  const resolve = (groupId: string) => {
    const r = rows.get(groupId);
    return r?.length ? catalogOption(groupId, r) : { groupId, courseId: null, code: null, title: null, credits: null, rows: [] };
  };
  return normalizeProgram(raw, resolve);
}

async function plan(...codes: string[]): Promise<PlannedForAudit[]> {
  const ids = await findCourseIdsByCode(codes.map((c) => ({ dept: c.split(" ")[0], number: c.split(" ")[1] })));
  const courses = await getCourses(codes.map((c) => ids.get(c)!));
  expect(courses).toHaveLength(codes.length);
  return courses.map((c) => ({ courseId: c.id, credits: c.credits.min, code: `${c.dept} ${c.number}` }));
}

const find = (p: Program, name: string) => p.requirements.flatMap((r) => r.rules).find((r) => r.name === name) as CoursesRule;

describe("AND groups (#179)", () => {
  it("turns an entry with logic and into one linked choice per course", async () => {
    const calc = find(await eeProgram(), "Multivariable Calculus");
    expect(calc.choices).toHaveLength(3);
    expect(calc.choices[0].group).toBeUndefined();
    expect(calc.choices[0].options.length).toBeGreaterThan(1);
    expect(calc.choices[1].group).toBeDefined();
    expect(calc.choices[1].group).toBe(calc.choices[2].group);
  });

  it("is satisfied by the 4-credit course, or by both UMTMP courses, but not by one 2-credit course", async () => {
    const calc = find(await eeProgram(), "Multivariable Calculus");
    const both = evaluateRule(calc, await plan("MATH 2472", "MATH 2473"));
    expect(both).toMatchObject({ satisfied: true, filled: 1, coursesCount: 2, credits: 4 });
    const four = evaluateRule(calc, await plan("MATH 2263"));
    expect(four).toMatchObject({ satisfied: true, credits: 4 });
    const one = evaluateRule(calc, await plan("MATH 2472"));
    expect(one.satisfied).toBe(false);
    expect(one.filled).toBe(0);
  });

  it("does not let a stray half of the group stop the 4-credit course from satisfying", async () => {
    const calc = find(await eeProgram(), "Multivariable Calculus");
    expect(evaluateRule(calc, await plan("MATH 2263", "MATH 2472")).satisfied).toBe(true);
  });

  it("applies to Linear Algebra and Differential Equations the same way", async () => {
    const lin = find(await eeProgram(), "Linear Algebra and Differential Equations");
    expect(lin.choices.some((c) => c.group)).toBe(true);
    const groupCodes = lin.choices.filter((c) => c.group).map((c) => c.options[0].code!);
    const both = evaluateRule(lin, await plan(...groupCodes));
    expect(both.satisfied).toBe(true);
    expect(evaluateRule(lin, await plan(groupCodes[0])).satisfied).toBe(false);
  });
});
