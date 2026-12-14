import { beforeEach, describe, expect, it } from "vitest";
import { groupByYear } from "@/domain/planOps";
import { toTermCode } from "@/domain/terms";
import { currentTerm } from "@/domain/health";
import { useDisplaySettings } from "./displaySettings";
import { earlierYearsText, isPastYear, splitPastYears } from "./pastYears";

const sem = (year: number, season: "fall" | "spring" | "summer") => ({
  index: toTermCode({ year, season }),
  courses: [],
});
const years = groupByYear([
  sem(2023, "fall"),
  sem(2024, "spring"),
  sem(2024, "summer"), // 2023-24
  sem(2024, "fall"),
  sem(2025, "spring"), // 2024-25
  sem(2025, "fall"),
  sem(2026, "spring"),
  sem(2026, "summer"), // 2025-26
  sem(2026, "fall"),
  sem(2027, "spring"), // 2026-27
]);
const now = currentTerm(new Date(2026, 11, 14)); // Fall 2026

describe("past years", () => {
  it("a year is past only when all of its terms are before the current term", () => {
    expect(years.map((g) => isPastYear(g, now))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
  it("the year containing the current term is never hidden, even if some terms are over", () => {
    const spring = currentTerm(new Date(2026, 2, 1)); // Spring 2026 is inside 2025-26
    expect(years.map((g) => isPastYear(g, spring))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
  it("hides nothing when the setting is off", () => {
    expect(splitPastYears(years, now, false)).toEqual({
      visible: years,
      hiddenCount: 0,
    });
  });
  it("replaces past years with a count when on", () => {
    const { visible, hiddenCount } = splitPastYears(years, now, true);
    expect(hiddenCount).toBe(3);
    expect(visible.map((g) => g.startYear)).toEqual([2026]);
  });
  it("words the summary row", () => {
    expect(earlierYearsText(1)).toBe("1 earlier year hidden");
    expect(earlierYearsText(2)).toBe("2 earlier years hidden");
  });
});

describe("display settings for years", () => {
  beforeEach(() =>
    useDisplaySettings.setState({ hidePastYears: false, collapsedYears: [] }),
  );
  it("toggles hidePastYears", () => {
    useDisplaySettings.getState().setHidePastYears(true);
    expect(useDisplaySettings.getState().hidePastYears).toBe(true);
  });
  it("collapses and expands all years", () => {
    useDisplaySettings.getState().setCollapsedYears([2025, 2026]);
    expect(useDisplaySettings.getState().collapsedYears).toEqual([2025, 2026]);
    useDisplaySettings.getState().setCollapsedYears([]);
    expect(useDisplaySettings.getState().collapsedYears).toEqual([]);
  });
});
