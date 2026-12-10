import { describe, expect, it } from "vitest";
import { pickCourses } from "@/domain/autofill";
import { evaluateProgram, type Program, type RuleResult } from "@/domain/requirements";
import { courseCode } from "@/domain/course";
import { catalogOption, findCourseRowsByGroupIds, getCourses } from "@/server/catalog/courses";
import chls from "./__fixtures__/chls-ba.json";
import cwm from "./__fixtures__/creative-writing-minor.json";
import ee from "./__fixtures__/ee-bee.json";
import { collectGroupIds, normalizeProgram, pickCurrentVersion, type RawProgram } from "./normalize";

/** Autofill fixes #184 and #185 on real CourseDog programs (Hadi's Claude, 2026-12-09), resolved against data/catalog.db. */
async function load(fixture: unknown): Promise<Program> {
  const raw = pickCurrentVersion(fixture as Record<string, RawProgram>)!;
  const rows = await findCourseRowsByGroupIds(collectGroupIds(raw));
  return normalizeProgram(raw, (groupId) => {
    const r = rows.get(groupId);
    return r?.length ? catalogOption(groupId, r) : { groupId, courseId: null, code: null, title: null, credits: null, rows: [] };
  });
}

describe("autofill on real programs", () => {
  it("#184: EE 'Additional Approved Technical Electives' (leading 0-unit branch) gets a pick from a required branch", async () => {
    const result = evaluateProgram(await load(ee), []);
    const rules = result.requirements.flatMap((r) => r.rules);
    const find = (r: RuleResult, name: string): RuleResult | undefined => (r.rule.name === name ? r : (r.children ?? []).map((c) => find(c, name)).find(Boolean));
    const group = rules.map((r) => find(r, "Additional Approved Technical Electives")).find((r) => r?.rule.kind === "anyOf")!;
    expect(group.satisfied).toBe(false);
    expect(group.children![0].units).toBe(0);
    const required = new Set(
      group.children!.filter((c) => c.units > 0).flatMap((c) => (c.rule.kind === "courses" ? c.rule.choices.flatMap((ch) => ch.options.map((o) => o.courseId)) : [])),
    );
    expect(required.size).toBeGreaterThan(0);
    const { picks } = pickCourses([result], new Set());
    expect(picks.some((p) => required.has(p.courseId))).toBe(true);
  });

  it("#185: same-named 'Electives' in two programs stay distinct in reasons", async () => {
    const results = [evaluateProgram(await load(chls), []), evaluateProgram(await load(cwm), [])];
    const { picks } = pickCourses(results, new Set());
    const reasons = picks.flatMap((p) => p.reasons);
    expect(reasons.length).toBeGreaterThan(0);
    for (const r of reasons) expect(r).toContain(": ");
    const names = results.map((x) => x.program.name);
    expect(names.every((n) => reasons.some((r) => r.startsWith(`${n}: `)))).toBe(true);
  });

  it("#221: EE Technical Elective Program is satisfied after the picks, or reported in skipped", async () => {
    const program = await load(ee);
    expect(program.id).toBe("026421707");
    const locked = [998, 1693, 1501, 1812, 2065, 344, 1403, 4, 1178, 6118];
    const info = new Map((await getCourses(locked)).map((c) => [c.id, c]));
    const audit = (ids: number[]) => ids.map((courseId) => ({ courseId, credits: info.get(courseId)?.credits.min ?? 0, code: info.get(courseId) ? courseCode(info.get(courseId)!) : null }));
    const before = evaluateProgram(program, audit(locked));
    const name = "Electrical Engineering Technical Elective Program";
    expect(before.requirements.find((r) => r.requirement.name === name)!.satisfied).toBe(false);

    const all = new Set(locked);
    // As in the UI, picks are re-made as the course cache fills in their credits and codes, until stable.
    const run = () => pickCourses([before], all, (id) => info.get(id)?.credits.min, (id) => (info.get(id) ? courseCode(info.get(id)!) : null));
    let { picks, skipped } = run();
    for (let i = 0; i < 6 && picks.some((p) => !info.has(p.courseId)); i++) {
      for (const c of await getCourses(picks.map((p) => p.courseId))) info.set(c.id, c);
      ({ picks, skipped } = run());
    }
    const after = evaluateProgram(program, audit([...locked, ...picks.map((p) => p.courseId)]));
    const req = after.requirements.find((r) => r.requirement.name === name)!;
    expect(req.satisfied || skipped.includes(name)).toBe(true);
  });
});
