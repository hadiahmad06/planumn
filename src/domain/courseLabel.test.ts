import { describe, expect, it } from "vitest";
import type { CourseSummary } from "./course";
import { courseLine } from "./courseLabel";

const csci = { id: 1, dept: "CSCI", number: "2041", title: "Programming", credits: { min: 4, max: 4 } } as unknown as CourseSummary;

describe("courseLine", () => {
  it("shows the code and title for a loaded course", () => {
    expect(courseLine(1, { 1: csci }, {}, false).heading).toBe("CSCI 2041");
  });
  it("says Loading while the catalog has not answered, not Unknown course", () => {
    expect(courseLine(2, {}, {}, false).heading).toBe("Loading…");
  });
  it("says Unknown course only once the catalog answered without it", () => {
    expect(courseLine(2, {}, { 2: true }, false).heading).toBe("Unknown course");
  });
  it("says the details could not load when the request failed", () => {
    expect(courseLine(2, {}, {}, true).heading).toBe("Course not loaded");
  });
});
