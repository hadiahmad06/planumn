import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { COURSE_TERMS_SQL } from "../../src/server/catalog/d1Schema.ts";
import { optionFromRows, type CourseOption, type Program } from "../../src/domain/requirements";
import { normalizeProgram, pickCurrentVersion, type RawProgram } from "../../src/server/programs/normalize";

/**
 * Program definitions for the UI audit's heavy fixtures (Hadi's Claude, 2026-12-14).
 *
 * The definitions are the repo's committed real CourseDog responses (`src/server/programs/__fixtures__`), run
 * through the same `normalizeProgram` the app uses. Courses resolve against `data/catalog.db` the way
 * `getProgram` does (`findCourseRowsByGroupIds` + `catalogOption`), but with `node:sqlite` directly: the app's
 * own catalog module is `server-only` and cannot be imported by the Playwright runner. Nothing here uses the network.
 */
const ROOT = process.cwd();

export const FIXTURE_FILES = {
  ee: "ee-bee.json",
  cs: "cs-bs.json",
  chls: "chls-ba.json",
  writing: "creative-writing-minor.json",
} as const;
export type FixtureKey = keyof typeof FIXTURE_FILES;

interface GroupRow {
  courseId: number;
  code: string;
  title: string;
  credits: { min: number; max: number };
  lastTerm: string | null;
}

function openCatalog() {
  const db = new DatabaseSync(":memory:");
  const uriPath = path.join(ROOT, "data/catalog.db").replace(/[%?#]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
  db.prepare("ATTACH DATABASE ? AS cat").run(`file:${uriPath}?mode=ro`);
  for (const sql of COURSE_TERMS_SQL) db.exec(sql);
  return db;
}

let loaded: Promise<Record<FixtureKey, Program>> | null = null;

/** Every fixture program, normalized against the bundled catalog (once per process). */
export function fixturePrograms(): Promise<Record<FixtureKey, Program>> {
  loaded ??= Promise.resolve().then(() => {
    const db = openCatalog();
    const subjects = new Set((db.prepare(`SELECT dept_abbr AS code FROM departmentdistribution WHERE campus = 'UMNTC'`).all() as { code: string }[]).map((d) => d.code));
    const rowsFor = db.prepare(
      `SELECT c.id, c.dept_abbr, c.course_num, c.class_desc, c.cred_min, c.cred_max, t.terms
       FROM classdistribution c LEFT JOIN course_terms t ON t.class_id = c.id
       WHERE c.campus = 'UMNTC' AND c.courseGroupId = ? ORDER BY c.id`,
    );
    const out = {} as Record<FixtureKey, Program>;
    for (const key of Object.keys(FIXTURE_FILES) as FixtureKey[]) {
      const file = path.join(ROOT, "src/server/programs/__fixtures__", FIXTURE_FILES[key]);
      const raw = pickCurrentVersion(JSON.parse(readFileSync(file, "utf8")) as Record<string, RawProgram>);
      if (!raw) throw new Error(`No current version in ${FIXTURE_FILES[key]}`);
      const resolve = (groupId: string): CourseOption => {
        const rows = (rowsFor.all(groupId) as { id: number; dept_abbr: string; course_num: string; class_desc: string; cred_min: number | null; cred_max: number | null; terms: string | null }[]).map(
          (r): GroupRow => {
            const min = r.cred_min ?? r.cred_max ?? 0;
            const terms = r.terms ? r.terms.split(",") : [];
            return {
              courseId: r.id,
              code: `${r.dept_abbr} ${r.course_num}`,
              title: r.class_desc,
              credits: { min, max: r.cred_max ?? min },
              lastTerm: terms.length ? terms.reduce((a, b) => (b > a ? b : a)) : null,
            };
          },
        );
        return rows.length ? optionFromRows(groupId, rows) : { groupId, courseId: null, code: null, title: null, credits: null, rows: [] };
      };
      out[key] = normalizeProgram(raw, resolve, undefined, subjects);
    }
    return out;
  });
  return loaded;
}

/** Catalog course ids named by a program's rules, in the program's order (each once). */
export function programCourseIds(program: Program): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.courseId === "number" && !seen.has(o.courseId)) {
      seen.add(o.courseId);
      ids.push(o.courseId);
    }
    for (const k of Object.keys(o)) if (k !== "rows") walk(o[k]);
  };
  walk(program.requirements);
  return ids;
}

/**
 * Of `ids`, those the bundled catalog lists with a title and credits (a few program courses have neither),
 * so every seeded card shows a code, title and credits. Order kept.
 */
export function renderableCourseIds(ids: number[]): number[] {
  const db = openCatalog();
  const ok = new Set(
    (db.prepare(`SELECT id FROM classdistribution WHERE id IN (SELECT value FROM json_each(?)) AND TRIM(COALESCE(class_desc, '')) <> '' AND COALESCE(cred_max, cred_min, 0) > 0`).all(JSON.stringify(ids)) as { id: number }[]).map((r) => r.id),
  );
  return ids.filter((id) => ok.has(id));
}
