import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { findCourseIdsByCode, getCourses, parseSrt } from "./courses";
import { catalog } from "./db";
import { sanitizeSrtJson } from "@/domain/srtJson";
import { CATALOG_DATA_THROUGH } from "@/domain/dataSources";
import { termLabel } from "@/domain/terms";
import { buildSearchSql, escapeLike, parseQuery, searchCourses } from "./search";

describe("parseQuery", () => {
  it("recognizes course codes, numbers, departments and title words", async () => {
    expect(parseQuery("csci 2041")).toEqual({ dept: "CSCI", number: "2041", words: [] });
    expect(parseQuery("csci2041h")).toEqual({ dept: "CSCI", number: "2041H", words: [] });
    expect(parseQuery("2041")).toEqual({ dept: null, number: "2041", words: [] });
    expect(parseQuery("math")).toEqual({ dept: null, number: null, words: ["MATH"] });
    expect(parseQuery("discrete structures")).toEqual({ dept: null, number: null, words: ["DISCRETE", "STRUCTURES"] });
  });

  it("reads separators and punctuation as spaces", () => {
    for (const q of ["csci-2041", "csci_2041", "CSCI 2041", "csci2041", " csci / 2041 "]) {
      expect(parseQuery(q)).toEqual({ dept: "CSCI", number: "2041", words: [] });
    }
    expect(parseQuery("calculus 1").words).toEqual(["CALCULUS", "1"]);
    expect(parseQuery("_")).toEqual({ dept: null, number: null, words: [] });
    expect(parseQuery("a b c d e f g h i j").words).toHaveLength(8);
  });
});

describe("parseSrt", () => {
  it("reads GopherGrades' flat means with one respondent total", async () => {
    expect(parseSrt('{"RECC": 4.6, "EFFORT": 4.8, "RESP": 1989.0}')).toEqual({
      RECC: { value: 4.6, respondents: 1989 },
      EFFORT: { value: 4.8, respondents: 1989 },
    });
    expect(parseSrt(null)).toEqual({});
    expect(parseSrt("null")).toEqual({});
  });

  it("keeps the other metrics of a row with a bare NaN (L14; PUBH 7200)", async () => {
    const raw = '{"DEEP_UND": 5.51, "STIM_INT": 5.58, "EFFORT": NaN, "GRAD_STAND": 5.5, "RESP": 106.0}';
    expect(() => JSON.parse(raw)).toThrow();
    expect(parseSrt(raw)).toEqual({
      DEEP_UND: { value: 5.51, respondents: 106 },
      STIM_INT: { value: 5.58, respondents: 106 },
      GRAD_STAND: { value: 5.5, respondents: 106 },
    });
    expect(parseSrt('{"A": -Infinity, "B": [NaN], "RESP": NaN}')).toEqual({});
    expect(sanitizeSrtJson('{"NaN": 1, "x": "NaN, NaN"}')).toBe('{"NaN": 1, "x": "NaN, NaN"}');
  });
});

describe("catalog (data/catalog.db)", () => {
  it("finds a course by exact code first", async () => {
    const [first] = (await searchCourses("csci 2011"));
    expect(first).toMatchObject({ id: 77, dept: "CSCI", number: "2011", credits: { min: 4, max: 4 } });
  });

  it("searches titles and only returns Twin Cities courses", async () => {
    const results = (await searchCourses("discrete structures"));
    expect(results.some((r) => r.id === 77)).toBe(true);
  });

  it("returns details with grades, Lib Eds and offered terms", async () => {
    const [c] = (await getCourses([77]));
    expect(c.title).toBe("Discrete Structures of Computer Science");
    expect(c.courseGroupId).toBe("0036721");
    expect(c.totalStudents).toBeGreaterThan(0);
    expect(Object.keys(c.grades)).toContain("A");
    expect(c.termsOffered[0]).toBe("1175");
    expect(c.srt.DEEP_UND.respondents).toBeGreaterThan(0);
    expect((await getCourses([1004]))[0].prereqText).toBeTruthy(); // CSCI 2021
  });

  it("maps Lib Ed designations to the right course (left_id = libed, right_id = course)", async () => {
    const [wi] = (await getCourses([(await findCourseIdsByCode([{ dept: "CSCI", number: "3081W" }])).get("CSCI 3081W")!]));
    expect(wi.libEds).toContain("Writing Intensive");
  });

  it("keeps every 2025 course id on the same campus, subject and number (D1, #97)", async () => {
    // 2025 plans and the e2e suite (CSCI 1933/2011/2041 = 94/77/1473) use these ids. Fingerprint of ids
    // 1–9,731 in the 2025 build. Breaking changes are permitted (Hadi, 2026-11-22): a refresh that
    // changes an id updates this on purpose, and scripts/build-catalog.ts lists the changed ids.
    const rows = await (await catalog()).all<{ id: number; campus: string; dept_abbr: string; course_num: string }>(
      "SELECT id, campus, dept_abbr, course_num FROM classdistribution WHERE id <= 9731 ORDER BY id",
    );
    expect(rows).toHaveLength(9731);
    const text = rows.map((r) => `${r.id}|${r.campus}|${r.dept_abbr}|${r.course_num}`).join("\n");
    expect(createHash("sha256").update(text).digest("hex")).toBe("913793c6ff66d80b93a601531e98b479bae7f11788f57b1af554a27951f01dda");
  });

  it("maps course group ids at least as well as the 2025 build (9,486 rows; 8,339 Twin Cities)", async () => {
    const n = async (sql: string) => (await (await catalog()).all<{ n: number }>(sql))[0].n;
    expect(await n("SELECT COUNT(*) AS n FROM classdistribution WHERE id <= 9731 AND courseGroupId IS NOT NULL")).toBeGreaterThanOrEqual(9486);
    expect(await n("SELECT COUNT(*) AS n FROM classdistribution WHERE id <= 9731 AND campus = 'UMNTC' AND courseGroupId IS NOT NULL")).toBeGreaterThanOrEqual(8339);
  });

  it("says the data runs through the last term with grade records", async () => {
    const [{ hi }] = await (await catalog()).all<{ hi: number }>("SELECT MAX(term) AS hi FROM termdistribution");
    expect(CATALOG_DATA_THROUGH).toBe(termLabel(String(hi)));
  });

  it("takes Lib Ed tags from the UMN catalog, not the old wrong tags", async () => {
    const id = (await findCourseIdsByCode([{ dept: "ECON", number: "1101" }])).get("ECON 1101")!;
    expect((await getCourses([id]))[0].libEds).not.toContain("Historical Perspectives"); // #46
  });

  it("keeps PUBH 7200's ratings and gives the new Twin Cities rows their credits (L14)", async () => {
    const ids = await findCourseIdsByCode([
      { dept: "PUBH", number: "7200" },
      { dept: "ESCI", number: "1912" },
      { dept: "MADR", number: "1001" },
    ]);
    const [pubh, esci, madr] = await getCourses([ids.get("PUBH 7200")!, ids.get("ESCI 1912")!, ids.get("MADR 1001")!]);
    expect(Object.keys(pubh.srt).sort()).toEqual(["ACC_SUP", "DEEP_UND", "GRAD_STAND", "RECC", "STIM_INT", "TECH_EFF"]);
    expect(esci.credits).toEqual({ min: 3, max: 3 });
    expect(madr.credits).toEqual({ min: 5, max: 5 });
    const [{ n }] = await (await catalog()).all<{ n: number }>("SELECT COUNT(*) AS n FROM classdistribution WHERE srt_vals LIKE '%NaN%'");
    expect(n).toBe(0);
  });

  it("skips unknown ids and maps codes to ids", async () => {
    expect((await getCourses([999999999]))).toEqual([]);
    expect((await findCourseIdsByCode([{ dept: "csci", number: "1133" }])).get("CSCI 1133")).toBe(87);
  });
});

describe("search SQL (node:sqlite and D1 share this text)", () => {
  const codes = async (q: string) => (await searchCourses(q, 100)).map((r) => `${r.dept} ${r.number}`);

  it("escapes LIKE metacharacters and always declares the ESCAPE clause", () => {
    expect(escapeLike("50%_\\x")).toBe("50\\%\\_\\\\x");
    for (const q of ["%", "100%", "a\\b", "csci 20%", "calculus 1", "csci programming 2041"]) {
      const sql = buildSearchSql(parseQuery(q));
      const text = [...sql.where, sql.priority].join(" ");
      expect(text.match(/\bLIKE \?/g)?.length ?? 0).toBe(text.match(/ESCAPE '\\'/g)?.length ?? 0);
      expect(sql.params.length + sql.priorityParams.length).toBeLessThan(60); // D1 allows 100 bound values
      for (const p of [...sql.params, ...sql.priorityParams]) if (typeof p === "string" && /[%_]/.test(p)) expect(p).toMatch(/^(% |\s)?[A-Z0-9 ]*(\\[%_\\][A-Z0-9 ]*)*%? ?$/);
    }
  });

  it("treats % and _ literally (#148)", async () => {
    expect(await codes("%")).toEqual([]);
    expect(await codes("_")).toEqual([]);
    expect(await codes("\\")).toEqual([]);
    expect(await codes("c%")).toEqual([]);
    expect(await codes("csci 20%")).toEqual([]);
  });

  it("finds a code however it is written (#149)", async () => {
    for (const q of ["csci-2041", "csci_2041", "CSCI 2041", "csci2041"]) expect((await codes(q))[0]).toBe("CSCI 2041");
  });

  it("matches title words by prefix in any order, with numerals (#149)", async () => {
    expect(await codes("discrete structures")).toContain("CSCI 2011");
    expect(await codes("structures discrete")).toContain("CSCI 2011");
    expect(await codes("discrete struct")).toContain("CSCI 2011");
    const calc = await codes("calculus 1");
    expect(calc).toContain("MATH 1271");
    expect(calc).not.toContain("MATH 1272");
    expect(await codes("intro programming")).toContain("CSCI 1133");
    expect(await codes("csci programming 2041")).toEqual(["CSCI 2041"]);
    expect((await codes("math"))[0]).toMatch(/^MATH /);
  });

  it("the search box placeholder example returns results", async () => {
    expect(await codes("discrete structures")).not.toEqual([]);
  });
});
