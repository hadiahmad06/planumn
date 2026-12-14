import { beforeEach, describe, expect, it } from "vitest";
import { useDisplaySettings } from "./displaySettings";

/** Hadi's Claude, 2026-12-14: the collapsed-programs set in the left rail. */
describe("collapsedPrograms", () => {
  beforeEach(() =>
    useDisplaySettings.setState({ collapsedPrograms: [], collapsedYears: [] }),
  );

  it("starts with every program expanded", () => {
    expect(useDisplaySettings.getState().collapsedPrograms).toEqual([]);
  });

  it("toggles a program id in and out", () => {
    const { toggleProgram } = useDisplaySettings.getState();
    toggleProgram("019627107");
    expect(useDisplaySettings.getState().collapsedPrograms).toEqual([
      "019627107",
    ]);
    toggleProgram("019627107");
    expect(useDisplaySettings.getState().collapsedPrograms).toEqual([]);
  });

  it("tracks programs independently of each other and of collapsed years", () => {
    const { toggleProgram, toggleYear } = useDisplaySettings.getState();
    toggleProgram("a");
    toggleProgram("b");
    toggleYear(2026);
    toggleProgram("a");
    expect(useDisplaySettings.getState().collapsedPrograms).toEqual(["b"]);
    expect(useDisplaySettings.getState().collapsedYears).toEqual([2026]);
  });
});
