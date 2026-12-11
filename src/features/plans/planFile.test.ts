import { describe, expect, it } from "vitest";
import { createEmptyPlan } from "@/domain/plan";
import { PlanFileError, parsePlanFile, planFileName, serializePlan } from "./planFile";

const plan = () => ({
  ...createEmptyPlan(),
  id: "local-abc",
  user_id: "someone",
  can_view: ["x"],
  title: "My CS plan",
  deletion_scheduled_at: "2027-01-01T00:00:00.000Z",
});

describe("plan files", () => {
  it("names the file after the title with the .planumn.json extension", () => {
    expect(planFileName("My CS plan!")).toBe("planumn-My-CS-plan.planumn.json");
    expect(planFileName("")).toBe("planumn-plan.planumn.json");
    expect(planFileName("Ünïcode ✨")).toBe("planumn-Unicode.planumn.json");
  });
  it("exports without id, owner, viewers or recycle-bin date", () => {
    const out = JSON.parse(serializePlan(plan()));
    expect(out).toMatchObject({ id: null, user_id: null, can_view: [], deletion_scheduled_at: null, title: "My CS plan" });
  });
  it("round-trips: what is exported parses back to the same plan", () => {
    const original = plan();
    const back = parsePlanFile(serializePlan(original));
    expect(back).toEqual({ ...original, id: null, user_id: null, can_view: [], deletion_scheduled_at: null });
  });
  it("rejects text that is not JSON", () => {
    expect(() => parsePlanFile("hello")).toThrow(PlanFileError);
  });
  it("rejects JSON that is not a plan", () => {
    expect(() => parsePlanFile("[]")).toThrow(PlanFileError);
    expect(() => parsePlanFile("null")).toThrow(PlanFileError);
    expect(() => parsePlanFile(JSON.stringify({ title: "x" }))).toThrow(/not a valid Planumn plan file/);
  });
  it("rejects a plan with an invalid semester or course", () => {
    const bad = serializePlan({ ...plan(), semesters: [{ index: "9999" as never, courses: [] }] });
    expect(() => parsePlanFile(bad)).toThrow(PlanFileError);
    const badCourse = serializePlan({ ...plan(), semesters: [{ index: "1259" as never, courses: [{ id: -1, lock: "unlocked" }] }] });
    expect(() => parsePlanFile(badCourse)).toThrow(PlanFileError);
  });
  it("clears ids and ownership from a hostile file", () => {
    const raw = JSON.stringify({ ...plan(), id: "local-victim", user_id: "u1" });
    expect(parsePlanFile(raw)).toMatchObject({ id: null, user_id: null, can_view: [], deletion_scheduled_at: null });
  });
});
