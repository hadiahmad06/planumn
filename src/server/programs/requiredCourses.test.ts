import { describe, expect, it } from "vitest";
import { evaluateProgram, type CoursesRule } from "@/domain/requirements";
import { catalogTextReadings } from "@/domain/catalogTextReadings";
import { normalizeProgram, type RawProgram } from "./normalize";
import { readRequiredCourses } from "./requiredCourses";

// Phase C/C5. The "Upper Division Writing Intensive within the Major" rule as CourseDog shapes it
// (EE B.E.E. and 96 other programs): data says 0 courses / 0 credits, the description says one is required.
const WI_TEXT =
  "<p>Students are required to take one upper division writing intensive course within the major. If that requirement has not been satisfied within the core major requirements, students must choose one course from the following list. Some of these courses may also fulfill other major requirements.</p>";
const list = (...v: string[]) => ({ condition: "courses", values: v.map((id) => ({ value: [id], logic: "and" })) });
const make = (programGroupId: string): RawProgram =>
  ({
    programGroupId,
    requisites: {
      a: [
        {
          id: "wi",
          name: "Upper Division Writing Intensive within the Major",
          rules: [
            {
              id: "wi-rule",
              name: "Upper Division Writing Intensive within the Major",
              condition: "completeVariableCoursesAndVariableCredits",
              minCourses: 0,
              minCredits: 0,
              maxCourses: 1,
              credits: 2,
              description: WI_TEXT,
              value: list("g1", "g2"),
            },
            {
              id: "pool",
              name: "Optional pool",
              condition: "completeVariableCoursesAndVariableCredits",
              minCourses: 0,
              minCredits: 0,
              maxCredits: 6,
              description: "<p>Students may take up to 6 credits from this list.</p>",
              value: list("g1"),
            },
          ],
        },
      ],
    },
  }) as unknown as RawProgram;

const resolve = (groupId: string) => ({
  groupId,
  courseId: groupId === "g1" ? 1 : 2,
  code: groupId === "g1" ? "ENGL 3001W" : "HIST 3002W",
  title: null,
  credits: { min: 3, max: 3 },
  rows: [],
});

describe("readRequiredCourses", () => {
  it.each([
    ["Students are required to take one upper division writing intensive course within the major.", 1],
    ["Students are required to take one Group A course within the sub-plan.", 1],
    ["Students are required to take two courses from the list.", 2],
    ["Students are required to complete 3 courses.", 3],
  ])("reads %s", (text, n) => expect(readRequiredCourses(text)).toBe(n));

  it.each([
    "Students are required to take MATH 1271.",
    "Students may be required to take one course if they have not placed out.",
    "Students are required to take one course unless exempt.",
    "Students are required to take 12 credits.",
    "Take one course from the list.",
    null,
  ])("reads nothing from %s", (text) => expect(readRequiredCourses(text)).toBeNull());
});

describe("required course counts read from text (C5)", () => {
  const program = normalizeProgram(make("026421707"), resolve);
  const [wi, pool] = program.requirements[0].rules as CoursesRule[];

  it("reads one course for the writing-intensive rule and nothing for an optional pool", () => {
    expect(wi.textMinCourses).toBe(1);
    expect([wi.minCourses, wi.minCredits]).toEqual([0, 0]);
    expect(pool.textMinCourses).toBeUndefined();
  });

  it("counts it only where readings count (APAS-checked programs)", () => {
    const shown = evaluateProgram(program, [], { catalogText: "show" }).requirements[0];
    expect([shown.units, shown.filled]).toEqual([0, 0]);
    expect(catalogTextReadings(shown).count).toBe(1);

    const counted = evaluateProgram(program, [], { catalogText: "count" }).requirements[0];
    expect([counted.units, counted.filled, counted.satisfied]).toEqual([1, 0, false]);
    const met = evaluateProgram(program, [{ courseId: 2, credits: 3, code: "HIST 3002W" }], { catalogText: "count" }).requirements[0];
    expect([met.units, met.filled, met.satisfied]).toEqual([1, 1, true]);
  });

  it("defaults to counting only for the APAS-checked EE program", () => {
    expect(evaluateProgram(program, []).requirements[0].units).toBe(1);
    expect(evaluateProgram(normalizeProgram(make("000000000"), resolve), []).requirements[0].units).toBe(0);
  });
});
