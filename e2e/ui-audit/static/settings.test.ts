/** UI audit G (Hadi's Claude, Sonnet 5.5, 2026-12-14): the settings inventory can still see the display-settings store. */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { check, INVENTORY, report } from "./settings.ts";

const root = path.resolve(import.meta.dirname, "../../..");

describe("settings inventory", () => {
  it("reads every data field of the display-settings store, each with a setter", () => {
    const { fields } = check(root);
    expect(fields.map((f) => f.field)).toEqual(expect.arrayContaining(["colorKey", "hiddenSeasons", "layout", "collapsedYears", "collapsedPrograms", "hidePastYears"]));
    for (const f of fields) expect(f.setters.length, f.field).toBeGreaterThan(0);
  });
  it("lists theme in View and Settings and flags the non-persisting toggles", () => {
    const theme = INVENTORY.find((s) => s.id === "theme")!;
    expect(theme.places.map((p) => p.where).join()).toMatch(/View.*Settings/);
    const { findings } = report(root);
    expect(findings.every((f) => f.kind === "G" && f.severity === "candidate")).toBe(true);
    expect(findings.some((f) => /does not persist/.test(f.summary))).toBe(true);
  });
});
