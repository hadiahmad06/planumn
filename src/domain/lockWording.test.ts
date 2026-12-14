import { describe, expect, it } from "vitest";
import { lockPhase, lockPhaseForSemesters, lockWording } from "./lockWording";

// Dec 14 2026 is Fall 2026 ("1269").
const now = new Date(2026, 11, 14);

describe("lockPhase", () => {
  it("is taken for past terms, in progress for the current term, registered for future terms", () => {
    expect(lockPhase("1263", now)).toBe("taken");
    expect(lockPhase("1265", now)).toBe("taken");
    expect(lockPhase("1269", now)).toBe("in-progress");
    expect(lockPhase("1273", now)).toBe("registered");
    expect(lockPhase("1279", now)).toBe("registered");
  });

  it("treats prior credit as taken whatever its placeholder term", () => {
    expect(lockPhase("1279", now, "prior")).toBe("taken");
    expect(lockPhase("1269", now, "prior")).toBe("taken");
  });

  it("follows the date: the same term moves from registered to in progress to taken", () => {
    expect(lockPhase("1273", new Date(2026, 8, 1))).toBe("registered");
    expect(lockPhase("1273", new Date(2027, 1, 1))).toBe("in-progress");
    expect(lockPhase("1273", new Date(2027, 6, 1))).toBe("taken");
  });
});

describe("lockPhaseForSemesters", () => {
  it("uses the latest term", () => {
    expect(lockPhaseForSemesters([{ index: "1263" }, { index: "1273" }], now)).toBe("registered");
    expect(lockPhaseForSemesters([{ index: "1273" }, { index: "1263" }], now)).toBe("registered");
    expect(lockPhaseForSemesters([{ index: "1263" }, { index: "1269" }], now)).toBe("in-progress");
    expect(lockPhaseForSemesters([{ index: "1263" }, { index: "1265" }], now)).toBe("taken");
  });

  it("counts prior credit as taken", () => {
    expect(lockPhaseForSemesters([{ index: "1279", kind: "prior" }], now)).toBe("taken");
    expect(lockPhaseForSemesters([{ index: "1279", kind: "prior" }, { index: "1269" }], now)).toBe("in-progress");
  });
});

describe("lockWording", () => {
  it("words each phase", () => {
    expect(lockWording("taken")).toEqual({ locked: "Locked (taken)", lock: "Lock as taken", note: "Marked as already taken" });
    expect(lockWording("in-progress")).toEqual({ locked: "Locked (in progress)", lock: "Lock as in progress", note: "Marked as in progress" });
    expect(lockWording("registered")).toEqual({ locked: "Locked (registered)", lock: "Lock as registered", note: "Marked as registered" });
  });
});
