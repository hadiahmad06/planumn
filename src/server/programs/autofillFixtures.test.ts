import { describe, expect, it } from "vitest";
import { pickCourses } from "@/domain/autofill";
import { evaluateProgram, type Program, type RuleResult } from "@/domain/requirements";
import { catalogOption, findCourseRowsByGroupIds } from "@/server/catalog/courses";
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
});
