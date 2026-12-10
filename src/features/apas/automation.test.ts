import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

// extension/src/automation.js is plain browser JS (a global), loaded the way content scripts load it.
interface Auto {
  pageKind(pathname: string, hasAudit: boolean): string;
  auditId(href: string | null): string | null;
  isDegreeProgram(code: string): boolean;
  pickNewAudits(rows: { id: string | null; program: string; code?: string }[], baseline: string[]): { id: string | null; program: string }[];
  settle(prev: { ids: string[]; stable: number } | null, ids: string[], isLoad: boolean): { ids: string[]; stable: number; done: boolean };
  MAX_BATCH: number;
}
const ctx: { PLANUMN_AUTO?: Auto } = {};
runInNewContext(readFileSync(path.resolve(__dirname, "../../../extension/src/automation.js"), "utf8"), ctx);
const auto = ctx.PLANUMN_AUTO!;

describe("APAS audit automation helpers (extension/src/automation.js)", () => {
  it("knows the APAS pages", () => {
    expect(auto.pageKind("/selfservice/audit/create.html", false)).toBe("create");
    expect(auto.pageKind("/selfservice/audit/list.html", false)).toBe("list");
    expect(auto.pageKind("/selfservice/audit/read.html", true)).toBe("audit");
    expect(auto.pageKind("/selfservice/general/home.html", false)).toBe("other");
  });

  it("reads audit ids from list links", () => {
    expect(auto.auditId("read.html?id=JobQueueRun!!!!AAAA=")).toBe("JobQueueRun!!!!AAAA=");
    expect(auto.auditId("https://umn.uachieve.com/selfservice/audit/read.html?x=1&id=B%3D#top")).toBe("B=");
    expect(auto.auditId("list.html")).toBeNull();
  });

  it("tells degree programs from honors, lower-division and course checks", () => {
    expect(auto.isDegreeProgram("1019600271")).toBe(true);
    expect(auto.isDegreeProgram("1230100000")).toBe(false);
    expect(auto.isDegreeProgram("1050307000")).toBe(false);
    expect(auto.isDegreeProgram("LECHECK")).toBe(false);
  });

  it("picks every new audit: degree programs first, then the rest, each in list order", () => {
    const rows = [
      { id: "h2", program: "1230100000" },
      { id: "ee", program: "1026400217" },
      { id: "cs", program: "1019600271" },
      { id: "old", program: "1019600271" },
    ];
    expect(auto.pickNewAudits(rows, ["old"]).map((r) => r.id)).toEqual(["ee", "cs", "h2"]);
    expect(auto.pickNewAudits(rows, ["old", "ee"]).map((r) => r.id)).toEqual(["cs", "h2"]);
    expect(auto.pickNewAudits(rows.slice(3), ["old"])).toEqual([]);
    expect(auto.pickNewAudits([], [])).toEqual([]);
  });

  it("recognises a degree program by the code in the row when the link text is a title", () => {
    const rows = [
      { id: "h", program: "University Honors Program", code: "1230100000" },
      { id: "ee", program: "Electrical Engineering B.E.E.", code: "1026400217" },
      { id: "x", program: "Something", code: "" },
    ];
    expect(auto.pickNewAudits(rows, []).map((r) => r.id)).toEqual(["ee", "h", "x"]);
  });

  it("skips rows without an id and duplicates, and never sends more than MAX_BATCH", () => {
    const rows = [{ id: null, program: "1019600271" }, { id: "a", program: "x" }, { id: "a", program: "x" }];
    expect(auto.pickNewAudits(rows, []).map((r) => r.id)).toEqual(["a"]);
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, program: "1019600271" }));
    expect(auto.pickNewAudits(many, [])).toHaveLength(auto.MAX_BATCH);
  });

  it("settle: complete after the same set on two more list loads; any change starts over; polls never count", () => {
    let s = auto.settle(null, ["a"], true);
    expect(s).toEqual({ ids: ["a"], stable: 0, done: false });
    s = auto.settle(s, ["a"], false); // a poll on the same page
    expect(s.stable).toBe(0);
    s = auto.settle(s, ["a"], true);
    expect(s).toMatchObject({ stable: 1, done: false });
    s = auto.settle(s, ["a", "b"], true); // a second audit appeared
    expect(s).toEqual({ ids: ["a", "b"], stable: 0, done: false });
    s = auto.settle(s, ["b", "a"], true); // same set, other order
    s = auto.settle(s, ["a", "b"], true);
    expect(s).toMatchObject({ stable: 2, done: true });
    expect(auto.settle(null, [], true).done).toBe(false);
  });
});
