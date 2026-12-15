import type { Page } from "@playwright/test";
import { currentTerm } from "../../src/domain/health";
import { createEmptyPlan, type LockState, type PlaceholderCourse, type Plan, type Semester } from "../../src/domain/plan";
import { addPriorCredit } from "../../src/domain/planOps";
import type { Program } from "../../src/domain/requirements";
import { academicYear, nextTerm, seasonOf, termRange, toTermCode, type TermCode } from "../../src/domain/terms";
import { expect, openSeeded, stubBackends, test } from "../fixtures";
import { fixturePrograms, programCourseIds, renderableCourseIds } from "./programs";

/**
 * UI audit test bed, step 0 (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §4).
 *
 * Two heavy plans, SYNTHETIC: shaped like a real student's plan (several programs, years, prior credit,
 * placeholders, locks) with no real student data. Built on `e2e/fixtures.ts` (`openSeeded`, `stubbed`, the
 * offline API stubs). Program definitions are the repo's committed CourseDog responses run through the app's own
 * normalisation (`./programs.ts`); every seeded course id comes from those programs, so it exists in the bundled
 * `data/catalog.db` and the real `/api/courses` route renders it with a code, title and credits (no course stubs needed).
 *
 * Terms are computed from today's date with the app's own term helpers (`currentTerm`, `nextTerm`), so
 * "in progress" and "registered" never go stale: the plan's years are placed around the term in progress now.
 *
 * Not seeded: an APAS comparison. It is held in memory only (`importedAudit.ts`), and `/plan/apas` is behind
 * `NEXT_PUBLIC_APAS_IMPORT` (off in production builds, so off in the build this suite runs against). Loading one
 * offline needs a build with the flag on and a stand-in for the extension's `postMessage` bridge; see the ui-audit
 * plan's "Step 0 status".
 */

/** Programs by catalog-fixture key, plus ids used in plans. */
export const MATH_MINOR = { id: "0520MING07", name: "Mathematics Minor" } as const; // no fixture: its definition stub answers 404 ("unmatched")

export interface HeavyFixture {
  /** Short name for test titles. */
  name: string;
  plan: Plan;
  /** Program definitions the stub serves, by id. Any other program id answers 404. */
  programs: Record<string, Program>;
  /** Count of semesters a student sees (one `<section aria-label="Fall 2026">` each), not the prior-credit one. */
  terms: TermCode[];
  /** The prior-credit semester's items. */
  priorItems: number;
  /** Courses planned in the editor, not counting prior credit. */
  courseCount: number;
  /** Term in progress and the one after it (registered), as of today. */
  current: TermCode;
  registered: TermCode;
  /** Lib Ed codes the `/api/libed` stub gives these courses (the rest get none: Lib Ed is partly met). */
  libEd: Record<number, string[]>;
  /** Display settings to store before opening (zustand `planumn:display-settings`). */
  display: { hiddenSeasons: string[]; layout?: "years" | "seasons" };
}

const LIBED_CODES = ["AH", "LITR", "HIS", "SOCS", "CIV", "WI", "BIOL"];

function lockFor(term: TermCode, current: TermCode, registered: TermCode, index: number): LockState {
  if (term < current) return "locked";
  if (term === current) return index < 4 ? "locked" : "unlocked";
  if (term === registered) return "locked";
  return index % 5 === 0 ? "locked" : index % 5 === 1 ? "autofilled" : "unlocked";
}

interface Layout {
  title: string;
  programs: string[];
  /** Fall of the first academic year (calendar year). */
  firstFall: number;
  years: number;
  /** Catalog ids for the editor's terms, in order, and for prior credit. */
  ids: number[];
  priorIds: number[];
  priorSlots: PlaceholderCourse[];
  perTerm: number;
  /** Summer terms (in order) that get one course each. */
  summerCourses: number;
}

function buildPlan(l: Layout, now: Date): { plan: Plan; current: TermCode; registered: TermCode; used: number[] } {
  const current = currentTerm(now);
  const registered = nextTerm(current);
  const base = createEmptyPlan(now);
  const terms = termRange(toTermCode({ year: l.firstFall, season: "fall" }), l.years);
  let at = 0;
  let summers = 0;
  const used: number[] = [];
  const semesters: Semester[] = terms.map((index) => {
    const n = seasonOf(index) === "summer" ? (summers++ < l.summerCourses ? 1 : 0) : l.perTerm;
    const picked = l.ids.slice(at, at + n);
    at += n;
    used.push(...picked);
    return { index, courses: picked.map((id, i) => ({ id, lock: lockFor(index, current, registered, i) })) };
  });
  let plan: Plan = { ...base, title: l.title, programs: l.programs, semesters };
  plan = addPriorCredit(plan, now);
  plan = {
    ...plan,
    semesters: plan.semesters.map((s) =>
      s.kind === "prior" ? { ...s, courses: l.priorIds.map((id) => ({ id, lock: "locked" as const })), placeholders: l.priorSlots } : s,
    ),
  };
  return { plan, current, registered, used };
}

const regularTerms = (plan: Plan) => plan.semesters.filter((s) => s.kind !== "prior").map((s) => s.index);

/**
 * Heavy fixture 1: shaped like a real double major. EE B.E.E. + CS B.S. + a program with no definition on file;
 * 5 academic years; ~54 planned courses (past, in progress, registered, future); prior credit with 9 items, 3 of
 * them placeholders; locked courses in every period; a slot (placeholder) in a future term; a very long title;
 * Lib Ed partly met.
 */
export async function heavy1(now = new Date()): Promise<HeavyFixture> {
  const programs = await fixturePrograms();
  const ee = renderableCourseIds(programCourseIds(programs.ee));
  const cs = renderableCourseIds(programCourseIds(programs.cs));
  const pool: number[] = [];
  for (let i = 0; pool.length < 80 && (i < ee.length || i < cs.length); i++) for (const list of [ee, cs]) if (i < list.length && !pool.includes(list[i])) pool.push(list[i]);
  if (pool.length < 60) throw new Error(`heavy 1 needs 60 catalog courses, the fixtures give ${pool.length}`);
  const year = academicYear(currentTerm(now));
  const { plan, current, registered, used } = buildPlan(
    {
      title:
        "Electrical Engineering B.E.E. and Computer Science B.S. double major, with the honors thesis, the signal processing technical elective program and a possible study abroad term in the third year",
      programs: [programs.ee.id, programs.cs.id, MATH_MINOR.id],
      firstFall: year - 2,
      years: 5,
      ids: pool.slice(0, 54),
      priorIds: pool.slice(54, 60),
      priorSlots: [
        { key: "ap-calc", label: "AP Calculus BC (score not in yet)", credits: 8 },
        { key: "ib-physics", label: "IB Physics HL", credits: 4 },
        { key: "transfer-elective", label: "Transfer elective (department to be decided)", credits: 3 },
      ],
      perTerm: 5,
      summerCourses: 4,
    },
    now,
  );
  // A slot in a future Fall, and a Lib Ed slot in a future Spring.
  const future = plan.semesters.filter((s) => s.kind !== "prior" && s.index > registered && seasonOf(s.index) !== "summer");
  plan.semesters = plan.semesters.map((s) =>
    s === future[1]
      ? { ...s, placeholders: [{ key: "slot-1", label: "CSCI 5xxx technical elective", credits: 3 }] }
      : s === future[2]
        ? { ...s, placeholders: [{ key: "slot-2", label: "Lib Ed: Global Perspectives", credits: 4, libEd: "GP" }] }
        : s,
  );
  const libEd: Record<number, string[]> = {};
  [2, 7, 12, 18, 25, 33, 41].forEach((i, n) => (libEd[used[i]] = [LIBED_CODES[n % LIBED_CODES.length]]));
  return {
    name: "heavy 1 (EE + CS double major)",
    plan,
    programs: { [programs.ee.id]: programs.ee, [programs.cs.id]: programs.cs },
    terms: regularTerms(plan),
    priorItems: 9,
    courseCount: used.length,
    current,
    registered,
    libEd,
    display: { hiddenSeasons: [] },
  };
}

/**
 * Heavy fixture 2: a different college and major set. CLA: Chicano-Latino Studies B.A. + Creative Writing minor;
 * a plan that started three years ago (the app has no catalog-year field; an earlier start is as close as a plan
 * gets to an older catalog year); transfer credit; a semester abroad (placeholders on an "abroad" term); the
 * summer terms hidden in the View settings, with two summer courses planned anyway.
 */
export async function heavy2(now = new Date()): Promise<HeavyFixture> {
  const programs = await fixturePrograms();
  const pool: number[] = [];
  const a = renderableCourseIds(programCourseIds(programs.chls));
  const b = renderableCourseIds(programCourseIds(programs.writing));
  for (let i = 0; i < Math.max(a.length, b.length); i++) for (const list of [a, b]) if (i < list.length && !pool.includes(list[i])) pool.push(list[i]);
  if (pool.length < 37) throw new Error(`heavy 2 needs 37 catalog courses, the fixtures give ${pool.length}`);
  const year = academicYear(currentTerm(now));
  const { plan, current, registered, used } = buildPlan(
    {
      title: "Chicano-Latino Studies B.A. with a Creative Writing minor",
      programs: [programs.chls.id, programs.writing.id],
      firstFall: year - 3,
      years: 4,
      ids: pool.slice(0, 32),
      priorIds: pool.slice(32, 37),
      priorSlots: [
        { key: "tr-spanish", label: "Transfer: Spanish (community college)", credits: 8 },
        { key: "tr-comp", label: "Transfer: composition", credits: 3 },
        { key: "tr-hist", label: "Transfer: history elective", credits: 3, libEd: "HIS" },
      ],
      perTerm: 4,
      summerCourses: 2,
    },
    now,
  );
  // A semester abroad: the second spring becomes an "abroad" term whose courses move to placeholders.
  const abroadTerm = regularTerms(plan).filter((t) => seasonOf(t) === "spring")[1];
  plan.semesters = plan.semesters.map((s) =>
    s.index === abroadTerm
      ? { ...s, kind: "abroad" as const, courses: [], placeholders: [{ key: "abroad-1", label: "Study abroad: Oaxaca, Spanish and culture", credits: 12 }, { key: "abroad-2", label: "Study abroad: elective", credits: 3 }] }
      : s,
  );
  const libEd: Record<number, string[]> = {};
  [1, 5, 9].forEach((i, n) => (libEd[used[i]] = [["AH", "SOCS", "HIS"][n]]));
  return {
    name: "heavy 2 (CLA B.A. + minor, transfer, abroad, summers hidden)",
    plan,
    programs: { [programs.chls.id]: programs.chls, [programs.writing.id]: programs.writing },
    terms: regularTerms(plan),
    priorItems: 8,
    courseCount: plan.semesters.filter((s) => s.kind !== "prior").reduce((n, s) => n + s.courses.length, 0),
    current,
    registered,
    libEd,
    display: { hiddenSeasons: ["summer"] },
  };
}

/**
 * Stub the program and Lib Ed routes for a heavy fixture, on top of `stubBackends` (which `stubbed` already
 * ran): programs in `fixture.programs` answer with their normalized definition, every other id answers 404;
 * `/api/libed` answers the fixture's designations (none for other courses). Later routes win in Playwright.
 */
export async function stubHeavy(page: Page, fixture: HeavyFixture) {
  await page.route("**/api/programs/*", (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop() ?? "");
    const program = fixture.programs[id];
    return program ? route.fulfill({ json: program }) : route.fulfill({ status: 404, json: { error: "Program not found" } });
  });
  await page.route("**/api/libed?*", (route) => {
    const ids = (new URL(route.request().url()).searchParams.get("ids") ?? "").split(",").filter(Boolean);
    return route.fulfill({ json: Object.fromEntries(ids.map((id) => [id, fixture.libEd[Number(id)] ?? []])) });
  });
}

/** Store the fixture's View settings before the app loads (what `useDisplaySettings` persists). */
export async function seedDisplaySettings(page: Page, settings: Record<string, unknown>) {
  await page.addInitScript((value) => {
    try {
      if (window.location.protocol.startsWith("http") && !sessionStorage.getItem("e2e:display")) {
        const key = "planumn:display-settings";
        const current = JSON.parse(localStorage.getItem(key) ?? '{"state":{},"version":0}');
        localStorage.setItem(key, JSON.stringify({ ...current, state: { ...current.state, ...value } }));
        sessionStorage.setItem("e2e:display", "1");
      }
    } catch {
      /* opaque origins have no storage */
    }
  }, settings);
}

/** Open a heavy fixture in the editor at /plan/local/<uuid>, offline, with its program and Lib Ed stubs. */
export async function openHeavy(page: Page, fixture: HeavyFixture, id = "local-e2e-heavy") {
  await stubHeavy(page, fixture);
  await seedDisplaySettings(page, fixture.display);
  await openSeeded(page, fixture.plan, id);
}

export { expect, stubBackends, test };
