// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import { createEmptyPlan } from "@/domain/plan";
import { buildSentPlan, readPlanResult, sendPlanMessage } from "./sendPlan";
import { APAS_PROTOCOL } from "./protocol";

/* L21 (Hadi's Claude): the extension's overlay logic against the synthetic APAS fixture (never a real report). */
interface Plan { courses: { code: string; term: string; label: string }[]; sentAt: string }
interface Inject {
  MARK: string;
  sanitizePlan(raw: unknown, max: number): Plan | null;
  listed(dept: string, number: string): { dept: string; number: string; wildcard: boolean } | null;
  matches(entry: { dept: string; number: string }, code: string): boolean;
  decorate(doc: Document, plan: Plan | null): number;
  undecorate(doc: Document): number;
}
const file = readFileSync(path.resolve(__dirname, "../../../extension/src/inject-core.js"), "utf8");
const ctx: { PLANUMN_INJECT?: Inject } = {};
runInNewContext(file, ctx);
const I = ctx.PLANUMN_INJECT!;
const html = readFileSync(path.resolve(__dirname, "__fixtures__/apas-audit-fake.html"), "utf8");
const plan = (...courses: [string, string, string][]): Plan => ({ sentAt: "2026-12-07T00:00:00Z", courses: courses.map(([code, term, label]) => ({ code, term, label })) });
const injected = () => [...document.querySelectorAll(`[${I.MARK}]`)];

beforeEach(() => {
  document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>[\s\S]*$/i, "");
});

describe("sanitizePlan", () => {
  it("keeps well-formed courses, drops the rest, dedupes and caps", () => {
    const raw = { sentAt: "x", courses: [
      { code: "CSCI 4011", term: "1279", label: "Fall 2027" },
      { code: "CSCI 4011", term: "1279", label: "Fall 2027" },
      { code: "<img src=x>", term: "1279", label: "Fall 2027" },
      { code: "EE 4161", term: "bad", label: "Fall 2027" },
      { code: "EE 4161", term: "1283", label: "Spring 2028" },
    ] };
    expect(I.sanitizePlan(raw, 10)?.courses.map((c) => c.code)).toEqual(["CSCI 4011", "EE 4161"]);
    expect(I.sanitizePlan(raw, 1)?.courses).toHaveLength(1);
    expect(I.sanitizePlan({ courses: [{ code: "EE 4161", term: "1279", label: "Spring 2028" }] }, 10)).toBeNull(); // label disagrees with term
    const junk = Array.from({ length: 50 }, () => null);
    expect(I.sanitizePlan({ courses: [...junk, { code: "EE 4161", term: "1283", label: "Spring 2028" }] }, 10)).toBeNull(); // past twice the cap, never read
    expect(I.sanitizePlan({ courses: [] }, 10)).toBeNull();
    expect(I.sanitizePlan("nope", 10)).toBeNull();
  });
});

describe("matching (docs/agent/heuristics.md, APAS injection)", () => {
  const m = (d: string, n: string, code: string) => I.matches(I.listed(d, n)!, code);
  it("strips the campus digit and padding", () => {
    expect(I.listed("1EE  ", "4161 ")).toMatchObject({ dept: "EE", number: "4161", wildcard: false });
  });
  it("matches honors / WI / V versions of a listed course", () => {
    expect(m("1CSCI", "1933", "CSCI 1933H")).toBe(true);
    expect(m("1PHYS", "1401V", "PHYS 1401")).toBe(true);
    expect(m("1CSCI", "1933", "CSCI 1934")).toBe(false);
  });
  it("matches level and subject wildcards", () => {
    expect(m("1CSCI", "4***", "CSCI 4161")).toBe(true);
    expect(m("1CSCI", "4***", "CSCI 5161")).toBe(false);
    expect(m("1CSCI", "4***", "EE 4161")).toBe(false);
    expect(m("1EE  ", "*****", "EE 3101")).toBe(true);
  });
});

describe("decorate", () => {
  it("labels listed courses with their planned term and adds a note to open sub-requirements", () => {
    const n = I.decorate(document, plan(["CSCI 4011", "1279", "Fall 2027"], ["EE 4161", "1283", "Spring 2028"]));
    expect(n).toBeGreaterThanOrEqual(2);
    const texts = injected().map((e) => e.textContent);
    expect(texts).toContain("from planu.mn: Fall 2027");
    expect(texts.some((t) => t?.startsWith("from planu.mn: your plan schedules") && t.includes("EE 4161 (Spring 2028)"))).toBe(true);
    expect(texts.some((t) => t?.includes("CSCI 4011 (Fall 2027)"))).toBe(true);
    // APAS prints "4011" twice in a list (and a "4***" pattern covers it too): one label per list
    const exact = [...document.querySelectorAll(".fromcourselist")].map((l) => [...l.querySelectorAll(`[${I.MARK}]`)].filter((e) => e.textContent === "from planu.mn: Fall 2027").length);
    expect(exact.length).toBeGreaterThan(0);
    expect(exact.every((c) => c === 1)).toBe(true);
    expect(injected().every((e) => (e as HTMLElement).title.includes("not part of your APAS audit"))).toBe(true);
  });

  it("never doubles a label or note in nested sub-requirements, and counts distinct labels", () => {
    const p = plan(["CSCI 4011", "1279", "Fall 2027"], ["CSCI 4011H", "1283", "Spring 2028"], ["CSCI 4131", "1283", "Spring 2028"], ["EE 4161", "1283", "Spring 2028"]);
    const n = I.decorate(document, p);
    for (const list of document.querySelectorAll(".fromcourselist")) {
      const t = [...list.querySelectorAll(`[${I.MARK}]`)].map((e) => e.textContent);
      expect(new Set(t).size).toBe(t.length);
    }
    const notes = injected().filter((e) => e.textContent?.startsWith("from planu.mn: your plan"));
    expect(new Set(notes.map((e) => e.parentElement)).size).toBe(notes.length);
    expect(n).toBe(injected().filter((e) => e.tagName === "SPAN").length);
  });

  it("a nested sub-requirement's status does not leak to its parent", () => {
    document.body.innerHTML = `<div id="audit"><div class="requirement"><div class="subrequirement" id="outer"><div class="subreqPretext"><span class="status Status_NO"></span></div><div class="subreqBody">
      <div class="subrequirement" id="inner"><div class="subreqPretext"><span class="status Status_OK"></span></div><div class="subreqBody"><table class="selectcourses"><tbody><tr class="selectfromcourses"><td><span class="course" department="1CSCI" number="4011"><span>1CSCI 4011</span></span></td></tr></tbody></table></div></div>
      <table class="selectcourses"><tbody><tr class="selectfromcourses"><td><span class="course" department="1CSCI" number="4131"><span>1CSCI 4131</span></span></td></tr></tbody></table></div></div></div></div>`;
    I.decorate(document, plan(["CSCI 4011", "1279", "Fall 2027"], ["CSCI 4131", "1279", "Fall 2027"]));
    const note = (id: string) => document.querySelector(`#${id}`)!.querySelectorAll(`div[${I.MARK}]`);
    expect(note("inner")).toHaveLength(0); // complete
    expect(note("outer")).toHaveLength(1); // open, and only lists its own course
    expect(note("outer")[0].textContent).toContain("CSCI 4131");
    expect(note("outer")[0].textContent).not.toContain("CSCI 4011");
  });

  it("shows every planned term for an exact entry, and names an honors match", () => {
    I.decorate(document, plan(["CSCI 4011", "1279", "Fall 2027"], ["CSCI 4011H", "1283", "Spring 2028"]));
    expect(injected().map((e) => e.textContent)).toContain("from planu.mn: Fall 2027; CSCI 4011H, Spring 2028");
  });

  it("is read-only: APAS's own text and elements are unchanged, and removing restores the page", () => {
    const before = document.documentElement.innerHTML;
    const forms = document.querySelectorAll("form, input, button, a[href]").length;
    I.decorate(document, plan(["CSCI 4011", "1279", "Fall 2027"]));
    expect(document.querySelectorAll("form, input, button, a[href]").length).toBe(forms);
    expect(I.undecorate(document)).toBeGreaterThan(0);
    expect(document.documentElement.innerHTML).toBe(before);
  });

  it("never stacks when run twice", () => {
    const p = plan(["CSCI 4011", "1279", "Fall 2027"]);
    I.decorate(document, p);
    const once = injected().length;
    I.decorate(document, p);
    expect(injected().length).toBe(once);
  });

  it("draws nothing for a plan with no matching course, or no plan", () => {
    expect(I.decorate(document, plan(["BIOL 1009", "1279", "Fall 2027"]))).toBe(0);
    expect(injected()).toHaveLength(0);
    expect(I.decorate(document, null)).toBe(0);
  });

  it("uses textContent only: a hostile label cannot add markup", () => {
    const safe = I.sanitizePlan({ courses: [{ code: "CSCI 4011", term: "1279", label: "Fall 2027" }] }, 5)!;
    I.decorate(document, safe);
    expect(document.querySelectorAll(`[${I.MARK}] *`)).toHaveLength(0);
  });
});

describe("page side: sending the plan", () => {
  const p = createEmptyPlan(new Date("2026-12-07T00:00:00Z"));
  const [s0, s1] = p.semesters;
  const withCourses = { ...p, semesters: [{ ...s0, kind: "prior" as const, courses: [{ id: 1, lock: "unlocked" as const }] }, { ...s1, courses: [{ id: 2, lock: "unlocked" as const }, { id: 3, lock: "unlocked" as const }] }] };
  const lookup = (id: number) => ({ 2: { dept: "CSCI", number: "4011" } }[id as 2]);

  it("sends codes and terms only, skips prior credit and unknown courses", () => {
    const sent = buildSentPlan(withCourses, lookup, new Date("2026-12-07T00:00:00Z"));
    expect(sent.courses).toEqual([{ code: "CSCI 4011", term: s1.index, label: expect.stringMatching(/^(Spring|Summer|Fall) \d{4}$/) }]);
    expect(JSON.stringify(sent)).not.toContain(p.title || "\u0000");
    expect(sendPlanMessage(sent)).toMatchObject({ source: APAS_PROTOCOL.PAGE_SOURCE, type: APAS_PROTOCOL.SEND_PLAN });
  });

  it("round-trips through the extension's own check", () => {
    const sent = buildSentPlan(withCourses, lookup);
    expect(I.sanitizePlan(JSON.parse(JSON.stringify(sent)), APAS_PROTOCOL.MAX_PLAN_COURSES)?.courses).toHaveLength(1);
  });

  it("only believes the bridge in this window", () => {
    const win = {};
    const self = { origin: "https://planu.mn", window: win };
    const data = { source: APAS_PROTOCOL.EXTENSION_SOURCE, type: APAS_PROTOCOL.PLAN_RESULT, ok: true, count: 3 };
    expect(readPlanResult({ data, origin: self.origin, source: win }, self)).toEqual({ ok: true, count: 3 });
    expect(readPlanResult({ data, origin: "https://evil.example", source: win }, self)).toBeNull();
    expect(readPlanResult({ data, origin: self.origin, source: {} }, self)).toBeNull();
  });
});
