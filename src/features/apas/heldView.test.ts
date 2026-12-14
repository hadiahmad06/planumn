import { describe, expect, it } from "vitest";
import type { ApasAudit } from "@/domain/apas";
import {
  defaultViewKey,
  isDegreeProgramCode,
  sameProgramNotes,
  importNotice,
  viewKey,
} from "./heldView";
import { importedAuditKey } from "./importedAudit";

// Synthetic audits: only the program matters here.
const fake = (code: string, title: string) =>
  ({
    program: { code, title },
    courses: [],
    requirements: [],
  }) as unknown as ApasAudit;
const cs = fake("1019600271", "Computer Science BSCompSc");
const honors = fake("1050307000", "University Honors Program");
const honorsAgain = fake("1050307000", "University Honors Program");
const held = (...a: ApasAudit[]) => a.map((x) => importedAuditKey(x));

describe("isDegreeProgramCode", () => {
  it("accepts a real degree part and rejects honors, minors and course checks", () => {
    expect(isDegreeProgramCode("1019600271")).toBe(true);
    expect(isDegreeProgramCode(" 1019600271 ")).toBe(true);
    expect(isDegreeProgramCode("1050307000")).toBe(false);
    expect(isDegreeProgramCode("2000400000")).toBe(false);
    expect(isDegreeProgramCode("LECHECK")).toBe(false);
  });
});

describe("defaultViewKey / viewKey", () => {
  it("defaults to the first degree program even when honors came last", () => {
    const h = held(honors, cs);
    expect(defaultViewKey(h)).toBe(h[1].key);
    expect(defaultViewKey(held(cs, honors))).toBe(h[1].key);
  });
  it("falls back to the last received when none is a degree program", () => {
    const other = fake("2000400000", "Accounting Minor");
    const h = held(honors, other);
    expect(defaultViewKey(h)).toBe(h[1].key);
  });
  it("is null with nothing held", () => {
    expect(defaultViewKey([])).toBeNull();
  });
  it("keeps a choice that is still held, else the default", () => {
    const h = held(cs, honors);
    expect(viewKey(h, h[1].key)).toBe(h[1].key);
    expect(viewKey(h, "gone")).toBe(h[0].key);
    expect(viewKey(h, null)).toBe(h[0].key);
  });
});

describe("sameProgramNotes", () => {
  it("names a program reported twice, and nothing when all differ", () => {
    expect(sameProgramNotes([cs, honors, honors])).toEqual([
      { title: "University Honors Program", count: 2 },
    ]);
    expect(sameProgramNotes([cs, honors])).toEqual([]);
    expect(sameProgramNotes([honors, honorsAgain, honors])[0].count).toBe(3);
  });
});

describe("importNotice", () => {
  const none = { sameProgram: [], replaced: [], keptNewer: [] };
  const honors = { title: "University Honors Program", count: 2 };
  it("is null when nothing was replaced or kept", () => {
    expect(importNotice(none)).toBeNull();
  });
  it("describes a rerun that replaced held reports", () => {
    expect(
      importNotice({
        ...none,
        replaced: [
          "Computer Science",
          "Electrical Engineering",
          "University Honors Program",
        ],
      }),
    ).toBe(
      "Replaced 3 reports you'd already added (Computer Science, Electrical Engineering, University Honors Program) with the newer ones.",
    );
    expect(importNotice({ ...none, replaced: ["Computer Science"] })).toBe(
      "Replaced 1 report you'd already added (Computer Science) with the newer one.",
    );
  });
  it("describes repeats within one batch", () => {
    expect(importNotice({ ...none, sameProgram: [honors] })).toBe(
      "2 reports were for University Honors Program. Kept the newest.",
    );
    expect(
      importNotice({
        ...none,
        sameProgram: [honors, { title: "Computer Science", count: 3 }],
      }),
    ).toBe(
      "2 reports were for University Honors Program and 3 for Computer Science. Kept the newest of each.",
    );
  });
  it("describes an older incoming report", () => {
    expect(
      importNotice({
        ...none,
        keptNewer: [
          { title: "Computer Science", preparedOn: "12/13/2026 06:00 PM" },
        ],
      }),
    ).toBe(
      "Kept your newer Computer Science report (12/13/2026 06:00 PM); the one you just sent is older.",
    );
    expect(
      importNotice({
        ...none,
        keptNewer: [
          { title: "A", preparedOn: "" },
          { title: "B", preparedOn: "" },
        ],
      }),
    ).toBe(
      "Kept your newer A and B reports; the ones you just sent are older.",
    );
  });
  it("combines what applies, in one paragraph", () => {
    expect(
      importNotice({
        sameProgram: [honors],
        replaced: ["Computer Science", "University Honors Program"],
        keptNewer: [],
      }),
    ).toBe(
      "Replaced 2 reports you'd already added (Computer Science, University Honors Program) with the newer ones. 2 reports were for University Honors Program. Kept the newest.",
    );
  });
});
