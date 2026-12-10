import { describe, expect, it } from "vitest";
import { SAMPLE_AUDIT, SAMPLE_CREDITS, SAMPLE_YEARS } from "./samplePlan";

describe("home page sample plan (Hadi's Claude)", () => {
  it("runs through the real evaluator", () => {
    const by = Object.fromEntries(SAMPLE_AUDIT.requirements.map((r) => [r.requirement.name, `${r.filled}/${r.units}`]));
    expect(by).toEqual({
      "Mathematics Core": "3/3",
      "Computer Science Introductory Core": "2/2",
      "Computer Science Core": "5/7",
    });
  });
  it("lists each course once, 12 credits a semester", () => {
    const courses = SAMPLE_YEARS.flatMap((y) => y.semesters.flatMap((s) => s.courses));
    expect(new Set(courses.map((c) => c.id)).size).toBe(courses.length);
    for (const s of SAMPLE_YEARS.flatMap((y) => y.semesters)) expect(s.courses.reduce((n, c) => n + c.credits.min, 0)).toBe(12);
    expect(SAMPLE_CREDITS).toBe(48);
  });
});
