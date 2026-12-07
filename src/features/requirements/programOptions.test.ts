import { describe, expect, it } from "vitest";
import { isGraduateMinorId, PROGRAM_OPTIONS, searchPrograms, UNDERGRAD_PROGRAM_OPTIONS } from "./programOptions";

describe("program options (#150, Hadi's Claude)", () => {
  it("lists Computer Science Minor once (the graduate MING07 twin is skipped)", () => {
    const minors = searchPrograms("computer science minor").filter((p) => p.name === "Computer Science Minor");
    expect(minors.map((p) => p.id)).toEqual(["0196MIN17"]);
  });

  it("has no two undergraduate options with the same name", () => {
    const names = UNDERGRAD_PROGRAM_OPTIONS.map((o) => o.name);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it("only drops graduate minors, and still names them for saved plans", () => {
    expect(UNDERGRAD_PROGRAM_OPTIONS.every((o) => !isGraduateMinorId(o.id))).toBe(true);
    expect(PROGRAM_OPTIONS.some((o) => o.id === "0196MING07")).toBe(true);
    expect(UNDERGRAD_PROGRAM_OPTIONS.some((o) => /B\./.test(o.name))).toBe(true);
  });
});
