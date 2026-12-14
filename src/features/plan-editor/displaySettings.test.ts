import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

/** Hadi's Claude, 2026-12-14 (UI audit #271 Q1): rail tools start collapsed, and settings saved before `openTools` existed still load. */
describe("openTools", () => {
  afterEach(() => {
    useDisplaySettings.setState({ openTools: [] });
    vi.unstubAllGlobals();
  });

  it("starts empty: every tool collapsed", () => {
    expect(useDisplaySettings.getState().openTools).toEqual([]);
  });

  it("opens and closes a tool independently of the others, without duplicates", () => {
    const { setToolOpen } = useDisplaySettings.getState();
    setToolOpen("lib-ed", true);
    setToolOpen("lib-ed", true);
    setToolOpen("minors", true);
    expect(useDisplaySettings.getState().openTools).toEqual(["lib-ed", "minors"]);
    setToolOpen("lib-ed", false);
    expect(useDisplaySettings.getState().openTools).toEqual(["minors"]);
  });

  it("loads a state saved before openTools existed with every tool collapsed and the old settings intact", async () => {
    const data = new Map<string, string>([["planumn:display-settings", JSON.stringify({ state: { colorKey: "level", collapsedPrograms: ["a"], layout: "years" }, version: 0 })]]);
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", { localStorage: storage }); // zustand reads window.localStorage
    vi.resetModules();
    const fresh = (await import("./displaySettings")).useDisplaySettings;
    const st = fresh.getState();
    expect(st.colorKey).toBe("level");
    expect(st.collapsedPrograms).toEqual(["a"]);
    expect(st.openTools).toEqual([]);
    expect(st.setToolOpen).toBeTypeOf("function");
  });
});
