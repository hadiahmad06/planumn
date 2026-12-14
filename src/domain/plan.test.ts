import { describe, expect, it } from "vitest";
import { createEmptyPlan, normalizeSemesters, planTermLabel, plannedCourseIds, semesterTitle, PRIOR_CREDIT_LABEL } from "./plan";
import { addPriorCredit } from "./planOps";

describe("plan", () => {
  it("creates an empty 4-year plan in the 2025 row shape", () => {
    const p = createEmptyPlan(new Date(2026, 3, 1));
    expect(p.semesters).toHaveLength(12);
    expect(p.semesters[0]).toEqual({ index: "1269", courses: [] });
    expect(p).toMatchObject({ id: null, user_id: null, programs: [], can_view: [], deletion_scheduled_at: null });
  });

  it("sorts and merges semesters", () => {
    const s = normalizeSemesters([
      { index: "1263", courses: [{ id: 2, lock: "unlocked" }] },
      { index: "1259", courses: [] },
      { index: "1263", courses: [{ id: 3, lock: "locked" }] },
    ]);
    expect(s.map((x) => x.index)).toEqual(["1259", "1263"]);
    expect(s[1].courses.map((c) => c.id)).toEqual([2, 3]);
  });

  it("lists unique planned course ids", () => {
    const p = createEmptyPlan();
    p.semesters[0].courses.push({ id: 77, lock: "unlocked" }, { id: 87, lock: "unlocked" });
    p.semesters[1].courses.push({ id: 77, lock: "unlocked" });
    expect(plannedCourseIds(p)).toEqual([77, 87]);
  });
});

describe("planTermLabel / semesterTitle (prior credit never shows its synthetic term)", () => {
  const base = createEmptyPlan(new Date(2026, 3, 1)); // Fall 2026 first
  const withPrior = addPriorCredit(base);
  const prior = withPrior.semesters.find((s) => s.kind === "prior")!;

  it("names the prior-credit term 'prior credit' and every other term as usual", () => {
    expect(prior.index).toBe("1265"); // Summer 2026, one term before Fall 2026
    expect(planTermLabel(withPrior, prior.index)).toBe("prior credit");
    expect(planTermLabel(withPrior, "1269")).toBe("Fall 2026");
    expect(planTermLabel(withPrior.semesters, prior.index)).toBe("prior credit");
  });

  it("treats a plan without prior credit, or no plan at all, as all-regular", () => {
    expect(planTermLabel(base, "1265")).toBe("Summer 2026");
    expect(planTermLabel(null, "1265")).toBe("Summer 2026");
    expect(planTermLabel(undefined, "1269")).toBe("Fall 2026");
  });

  it("does not mislabel a regular semester that shares the term code with no prior semester", () => {
    expect(planTermLabel({ semesters: [{ index: "1269", kind: "abroad" }] }, "1269")).toBe("Fall 2026");
  });

  it("titles the prior semester by its kind label and others by term", () => {
    expect(semesterTitle(prior)).toBe(PRIOR_CREDIT_LABEL);
    expect(semesterTitle({ index: "1269" })).toBe("Fall 2026");
  });
});
