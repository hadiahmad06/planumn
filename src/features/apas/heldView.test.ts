import { describe, expect, it } from "vitest";
import type { ApasAudit } from "@/domain/apas";
import {
  defaultViewKey,
  isDegreeProgramCode,
  sameProgramNotes,
  sameProgramText,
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
  it("words it plainly", () => {
    expect(
      sameProgramText({ title: "University Honors Program", count: 2 }),
    ).toBe("2 reports were for University Honors Program; the newest is kept.");
  });
});
