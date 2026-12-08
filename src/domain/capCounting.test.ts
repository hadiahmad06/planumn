import { describe, expect, it } from "vitest";
import type { CreditConstraint } from "./creditConstraints";
import { evaluateProgram, type CoursesRule, type PlannedForAudit, type Requirement, type Rule } from "./requirements";

// Regressions for the two cap bugs Claude reviewer A found on #93 (built from the review's shapes), under
// counting (Hadi, 2026-11-04: catalog-text readings count, tentatively, for APAS-checked programs).
const text = (kind: CreditConstraint["kind"], credits: number, scope?: string): CreditConstraint => ({ kind, credits, scope, source: "text", sentence: "" });
const coded = (id: number, code: string) => ({ groupId: String(id), courseId: id, code, title: null, credits: null, rows: [] });
const list = (id: string, name: string, items: [number, string][], extra: Partial<CoursesRule> = {}): CoursesRule => ({
  kind: "courses",
  id,
  name,
  notes: null,
  choices: items.map(([i, code]) => ({ options: [coded(i, code)] })),
  minCourses: 0,
  minCredits: 0,
  ...extra,
});
const one = (requirement: Requirement, planned: PlannedForAudit[]) =>
  evaluateProgram({ id: "x", name: "X", type: "Major", requirements: [requirement] }, planned, { catalogText: "count" }).requirements[0];
const at4 = (...items: [number, string][]): PlannedForAudit[] => items.map(([courseId, code]) => ({ courseId, credits: 4, code }));

describe("a requirement's total and caps (bug 1)", () => {
  const business = list("biz", "Business", [[1, "MGMT 3001"], [2, "MGMT 3002"]], { constraints: [text("max", 4)] });
  const other = list("other", "Other", [[3, "ECON 3101"]]);
  const planned = at4([1, "MGMT 3001"], [2, "MGMT 3002"], [3, "ECON 3101"]);

  it("caps the total by a top-level rule's 'at most 4 credits from this list', as inside an allOf", () => {
    const top = one({ id: "r", name: "Electives", notes: null, rules: [business, other], constraints: [text("total", 12)] }, planned);
    expect(top.constraints?.[0]).toMatchObject({ planned: 8, met: false });
    expect(top).toMatchObject({ satisfied: false, units: 1, filled: 0 });
    const group: Rule = { kind: "allOf", id: "g", name: "Electives", notes: null, constraints: [text("total", 12)], children: [business, other] };
    expect(one({ id: "r", name: "Electives", notes: null, rules: [group] }, planned).rules[0].constraints?.[0]).toMatchObject({ planned: 8, met: false });
  });

  it("applies the requirement's own 'max 4 from Business' to its total, as on a rule", () => {
    const uncapped = { ...business, constraints: undefined };
    const readings = [text("total", 12), text("max", 4, "Business")];
    const own = one({ id: "r", name: "Electives", notes: null, rules: [uncapped, other], constraints: readings }, planned);
    expect(own.constraints?.[0]).toMatchObject({ planned: 8, met: false });
    expect(own).toMatchObject({ satisfied: false, filled: 0 });
    const group: Rule = { kind: "allOf", id: "g", name: "Electives", notes: null, constraints: readings, children: [uncapped, other] };
    expect(one({ id: "r", name: "Electives", notes: null, rules: [group] }, planned).rules[0].constraints?.[0]).toMatchObject({ planned: 8, met: false });
  });
});

describe("a cap limits only its own part (bug 2, EE shape)", () => {
  const eePattern = { terms: [{ subjects: ["EE"], levels: [4, 5] }], exceptSubjects: [], exclude: [], include: [], forms: [], sentences: [] };
  const coreListed: [number, string][] = [
    [11, "EE 4111"],
    [12, "EE 4231"],
    [13, "EE 4301"],
    [14, "EE 4505"],
    [15, "EE 4161W"],
  ];
  const core: Rule = {
    kind: "allOf",
    id: "core",
    name: "Core Department Electives",
    notes: null,
    children: [
      list("core-list", "Core EE electives", coreListed),
      { kind: "text", id: "core-pat", name: "Additional 4xxx/5xxx EE courses", notes: null, text: "", pattern: eePattern },
    ],
  };
  const additionalItems: [number, string][] = [
    [21, "CSCI 4041"],
    [22, "MATH 4242"],
    [23, "PHYS 4101"],
    [24, "EE 5364"],
  ];
  const additional = list("add", "Additional Approved Technical Electives", additionalItems, {
    constraints: [text("max", 12, "Additional Approved Technical Electives")],
  });
  const ee: Requirement = {
    id: "te",
    name: "Technical Elective Program",
    notes: null,
    rules: [core, additional],
    constraints: [text("total", 34), text("min", 22, "Core Department Electives")],
  };
  const readings = (r: Requirement, planned: PlannedForAudit[]) => one(r, planned).constraints?.map((p) => [p.planned, p.met]);
  const met = [
    [36, true],
    [24, true],
  ];

  it("keeps EE 5364's credits in Core (its pattern) when Additional is over its cap, in either plan order", () => {
    const planned = at4(...coreListed, ...additionalItems);
    expect(readings(ee, planned)).toEqual(met);
    expect(readings(ee, [...planned].reverse())).toEqual(met);
    expect(one(ee, planned)).toMatchObject({ satisfied: true, units: 1, filled: 1 });
    // EE 5111 matches the pattern only: the same answer.
    expect(readings(ee, at4(...coreListed, ...additionalItems.slice(0, 3), [25, "EE 5111"]))).toEqual(met);
  });

  it("gives the same readings and progress whatever the plan order", () => {
    // Over the cap through Additional alone, with a min that shares Additional's courses, so which course loses credit matters.
    const extra = { ...additional, choices: [...additional.choices, { options: [coded(26, "CSCI 4061")] }] };
    const r: Requirement = { ...ee, rules: [core, extra], constraints: [...ee.constraints!, text("min", 8, "Additional Approved Technical Electives")] };
    const planned = at4(...coreListed.slice(0, 3), ...additionalItems, [26, "CSCI 4061"], [25, "EE 5111"]);
    const base = one(r, planned);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 25; i++) {
      const shuffled = planned
        .map((p) => ({ p, k: random() }))
        .sort((a, b) => a.k - b.k)
        .map((x) => x.p);
      const result = one(r, shuffled);
      expect(result.constraints).toEqual(base.constraints);
      expect([result.satisfied, result.units, result.filled]).toEqual([base.satisfied, base.units, base.filled]);
    }
  });
});

describe("a min on a part honours the caps inside it (bug 3, #94 review)", () => {
  const items: [number, string][] = [
    [11, "EE 4111"],
    [12, "EE 4231"],
    [13, "EE 4301"],
  ];
  const core: Rule = {
    kind: "allOf",
    id: "core",
    name: "Core Department Electives",
    notes: null,
    children: [list("extra", "Core Extra", items, { constraints: [text("max", 4)] })],
  };
  // The same three courses, uncapped, outside Core.
  const additional = list("add", "Additional Approved Technical Electives", items);
  const requirement = (constraints: CreditConstraint[]): Requirement => ({ id: "te", name: "Technical Elective Program", notes: null, rules: [core, additional], constraints });

  it("reads 4 of 12 from Core, not 12, when a list outside Core lists Core's capped courses", () => {
    const r = one(requirement([text("min", 12, "Core Department Electives")]), at4(...items));
    expect(r.constraints?.[0]).toMatchObject({ planned: 4, met: false });
    expect(r.satisfied).toBe(false);
  });

  it("still frees the courses for the requirement's total, through the uncapped list outside Core", () => {
    const r = one(requirement([text("total", 12), text("min", 12, "Core Department Electives")]), at4(...items));
    expect(r.constraints?.map((p) => [p.planned, p.met])).toEqual([
      [12, true],
      [4, false],
    ]);
  });
});

describe("a part's counted sum never exceeds what it can hold under its own caps (property, fixed seed)", () => {
  let seed = 94;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (n: number) => Math.floor(random() * n);
  const courses = Array.from({ length: 8 }, (_, i): [number, string] => [i + 1, `EE 4${i}01`]);

  interface Node {
    rule: Rule;
    cap?: number;
    children: Node[];
    ids: number[];
  }
  let names = 0;
  function node(depth: number): Node {
    const name = `Part ${++names}`;
    const cap = random() < 0.35 ? 1 + pick(8) : undefined;
    const constraints = cap ? [text("max", cap)] : undefined;
    if (depth < 3 && random() < 0.45) {
      const children = Array.from({ length: 1 + pick(3) }, () => node(depth + 1));
      return { rule: { kind: "allOf", id: name, name, notes: null, constraints, children: children.map((c) => c.rule) }, cap, children, ids: children.flatMap((c) => c.ids) };
    }
    const own = courses.filter(() => random() < 0.4);
    const chosen = own.length ? own : [courses[pick(courses.length)]];
    return { rule: list(name, name, chosen, { constraints }), cap, children: [], ids: chosen.map(([id]) => id) };
  }
  const flat = (n: Node): Node[] => [n, ...n.children.flatMap(flat)];

  it("holds for 300 random requirements", () => {
    for (let i = 0; i < 300; i++) {
      names = 0;
      const top = Array.from({ length: 1 + pick(3) }, () => node(0));
      const credit = new Map(courses.map(([id]) => [id, 1 + pick(4)]));
      const planned = courses.filter(() => random() < 0.7).map(([courseId, code]) => ({ courseId, code, credits: credit.get(courseId)! }));
      const plannedCredits = (ids: Iterable<number>) => {
        const set = new Set(ids);
        return planned.filter((p) => set.has(p.courseId)).reduce((n, p) => n + p.credits, 0);
      };
      // Upper bound: the credits a part's lists hold, honouring every cap inside the part (its own included).
      const bound = (n: Node): number =>
        Math.min(n.cap ?? Infinity, n.children.length ? n.children.reduce((s, c) => s + bound(c), 0) : Infinity, plannedCredits(n.ids));
      const parts = top.flatMap(flat);
      const constraints = [text("total", 1), ...parts.map((n) => text("min", 1, n.rule.name))];
      const r = one({ id: "r", name: "R", notes: null, rules: top.map((n) => n.rule), constraints }, planned);
      const [total, ...mins] = r.constraints!;
      expect(total.planned, `case ${i}, total`).toBeLessThanOrEqual(Math.min(top.reduce((s, n) => s + bound(n), 0), plannedCredits(parts.flatMap((n) => n.ids))));
      parts.forEach((n, k) => {
        expect(mins[k].planned, `case ${i}, ${n.rule.name}`).not.toBeNull();
        expect(mins[k].planned!, `case ${i}, ${n.rule.name}`).toBeLessThanOrEqual(bound(n));
      });
    }
  });
});

// L18 (#126): the two gaps listed under "Known gaps" of the caps row in heuristics.md after #94.
describe("a max line leaves out courses that count elsewhere (L18, bug 4)", () => {
  const business = list("biz", "Business", [[1, "MGMT 3001"], [2, "MGMT 3002"]]);
  const shared = list("other", "Other", [[1, "MGMT 3001"], [3, "ECON 3101"]]);
  const planned = at4([1, "MGMT 3001"], [2, "MGMT 3002"]);

  it("reads 4 of 'at most 4', not 8, when one of Business's courses also sits in an uncapped list", () => {
    const r = one({ id: "r", name: "Electives", notes: null, rules: [business, shared], constraints: [text("max", 4, "Business"), text("total", 8)] }, planned);
    expect(r.constraints?.map((p) => [p.planned, p.met])).toEqual([
      [4, true],
      [8, true],
    ]);
  });

  it("still reads over the cap when the shared course has no uncapped list", () => {
    const r = one({ id: "r", name: "Electives", notes: null, rules: [business], constraints: [text("max", 4, "Business")] }, planned);
    expect(r.constraints?.[0]).toMatchObject({ planned: 8, met: false });
  });
});

describe("a course listed only under two caps (L18, bug 5)", () => {
  // X is in both capped lists; Y only in A, Z only in B. Cutting X (not Y or Z) keeps 8 credits, not 4.
  const a = list("a", "List A", [[1, "MGMT 3001"], [2, "MGMT 3002"]], { constraints: [text("max", 4)] });
  const b = list("b", "List B", [[1, "MGMT 3001"], [3, "MGMT 3003"]], { constraints: [text("max", 4)] });
  const planned = at4([1, "MGMT 3001"], [2, "MGMT 3002"], [3, "MGMT 3003"]);
  const requirement = (constraints: CreditConstraint[]): Requirement => ({ id: "r", name: "Electives", notes: null, rules: [a, b], constraints });

  it("reads the best total the caps allow (8), whatever the plan order", () => {
    for (const order of [planned, [...planned].reverse(), [planned[1], planned[0], planned[2]]]) {
      expect(one(requirement([text("total", 8)]), order).constraints?.[0]).toMatchObject({ planned: 8, met: true });
    }
  });

  it("reads each part's own best for a min on it (X counts toward A when asked about A)", () => {
    const r = one(requirement([text("min", 4, "List A"), text("min", 4, "List B")]), planned);
    expect(r.constraints?.map((p) => [p.planned, p.met])).toEqual([
      [4, true],
      [4, true],
    ]);
  });

  it("never reads over the optimum (brute force over small overlapping caps, fixed seed)", () => {
    let seed = 126;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = (n: number) => Math.floor(random() * n);
    for (let i = 0; i < 200; i++) {
      const n = 3 + pick(3);
      const items: [number, string][] = Array.from({ length: n }, (_, k) => [k + 1, `EE 4${k}01`]);
      const credit = items.map(() => 1 + pick(4));
      const caps = Array.from({ length: 2 }, () => ({ ids: items.map(([id]) => id).filter(() => random() < 0.6), limit: 1 + pick(6) })).filter((c) => c.ids.length);
      const rules = caps.map((c, k) => list(`c${k}`, `Cap ${k}`, items.filter(([id]) => c.ids.includes(id)), { constraints: [text("max", c.limit)] }));
      const covered = new Set(caps.flatMap((c) => c.ids));
      const rest = items.filter(([id]) => !covered.has(id));
      if (rest.length) rules.push(list("rest", "Rest", rest));
      const plan = items.map(([courseId, code], k) => ({ courseId, code, credits: credit[k] }));
      let best = 0;
      const x = new Array(n).fill(0);
      const go = (k: number) => {
        if (k === n) {
          if (caps.every((c) => c.ids.reduce((s, id) => s + x[id - 1], 0) <= c.limit)) best = Math.max(best, x.reduce((s, v) => s + v, 0));
          return;
        }
        for (let v = 0; v <= credit[k]; v++) ((x[k] = v), go(k + 1));
      };
      go(0);
      const read = one({ id: "r", name: "R", notes: null, rules, constraints: [text("total", 1)] }, plan).constraints![0].planned!;
      expect(read, `case ${i}`).toBeLessThanOrEqual(best);
      expect(read, `case ${i}`).toBe(best);
    }
  });
});

// Follow-up to L18 (#153, Hadi's Claude): the brute force again with zero-credit courses, an uncapped list
// overlapping the capped ones, and dept / min / max readings next to the total.
describe("every reading matches brute force with zero-credit courses and an uncapped overlap (#153)", () => {
  it("total, dept and min read the best the caps allow; max leaves out what counts elsewhere (fixed seed)", () => {
    let seed = 153;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = (n: number) => Math.floor(random() * n);
    for (let i = 0; i < 200; i++) {
      const n = 3 + pick(3);
      const items: [number, string][] = Array.from({ length: n }, (_, k) => [k + 1, `${k % 2 ? "MATH" : "EE"} 4${k}01`]);
      const credit = items.map(() => pick(5)); // 0 to 4: zero-credit courses are planned too
      const caps = Array.from({ length: 2 }, () => ({ ids: items.map(([id]) => id).filter(() => random() < 0.6), limit: 1 + pick(6) })).filter((c) => c.ids.length);
      const free = new Set(items.map(([id]) => id).filter(() => random() < 0.35)); // listed by an uncapped list too
      const rules = caps.map((c, k) => list(`c${k}`, `Cap ${k}`, items.filter(([id]) => c.ids.includes(id)), { constraints: [text("max", c.limit)] }));
      const covered = new Set([...caps.flatMap((c) => c.ids), ...free]);
      const uncapped = items.filter(([id]) => free.has(id) || !covered.has(id));
      if (uncapped.length) rules.push(list("rest", "Rest", uncapped));
      const plan = items.map(([courseId, code], k) => ({ courseId, code, credits: credit[k] }));
      // Brute force: every split of each course's credits; a course in an uncapped list escapes the caps.
      const best = (aim: (id: number) => boolean, escape: Set<number>) => {
        let top = 0;
        const x = new Array(n).fill(0);
        const go = (k: number) => {
          if (k === n) {
            if (caps.every((c) => c.ids.filter((id) => !escape.has(id)).reduce((s, id) => s + x[id - 1], 0) <= c.limit)) {
              top = Math.max(top, x.reduce((s, v, j) => s + (aim(j + 1) ? v : 0), 0));
            }
            return;
          }
          for (let v = 0; v <= credit[k]; v++) ((x[k] = v), go(k + 1));
        };
        go(0);
        return top;
      };
      const isEE = (id: number) => items[id - 1][1].startsWith("EE");
      const inCap0 = (id: number) => caps[0].ids.includes(id);
      const readings = (constraints: CreditConstraint[]) => one({ id: "r", name: "R", notes: null, rules, constraints }, plan).constraints!;
      const read = readings([text("total", 1), text("dept", 1, "EE"), text("min", 1, "Cap 0")]);
      // Total and dept see the whole requirement's uncapped lists: `free` is the whole scope's.
      expect(read[0].planned, `case ${i}, total`).toBe(best(() => true, free));
      expect(read[1].planned, `case ${i}, dept`).toBe(best(isEE, free));
      // A min on Cap 0 uses the part's own `free` (uncapped lists inside Cap 0: none), so its sibling's list never frees its courses.
      if (caps.length) {
        expect(read[2].planned, `case ${i}, min`).toBe(best(inCap0, new Set()));
        // A max line sums the part's planned credits, minus courses an uncapped list in scope also lists (stated
        // alone: a max reading is itself a cap on its part). It uses the scope's `free` (the whole requirement's
        // uncapped lists) because it asks which courses count against this cap; a min uses the part's own `free`
        // because it asks how much the part can hold, and an uncapped list outside it frees nothing inside it.
        expect(readings([text("max", 1, "Cap 0")])[0].planned, `case ${i}, max`).toBe(caps[0].ids.filter((id) => !free.has(id)).reduce((s, id) => s + credit[id - 1], 0));
      }
    }
  });
});
