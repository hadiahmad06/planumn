import "server-only";
import type { CourseSummary } from "@/domain/course";
import { hasFilters, matchesFilters, type SearchFilters } from "@/domain/searchFilters";
import { CAMPUS, catalog } from "./db";
import { courseFacts } from "./facts";
import { toSummary, type CourseRow } from "./rows";

export interface ParsedQuery {
  dept: string | null;
  number: string | null;
  /** Title words (upper case, punctuation removed). Empty for a plain course code. */
  words: string[];
}

/** User-typed separators: whitespace and the punctuation courses are written with ("csci-2041", "csci_2041"). */
const SEPARATORS = /[\s\-_/.,:;()&]+/;
/** Most words used; keeps the query under D1's 100-bound-parameter limit (two parameters per word). */
const MAX_WORDS = 8;

/**
 * "csci 2041", "csci-2041", "csci_2041", "CSCI2041h" → dept CSCI, number 2041(H) · "2041" → number only
 * · anything else → title words (see docs/agent/heuristics.md, "Course search").
 */
export function parseQuery(raw: string): ParsedQuery {
  const tokens = raw.toUpperCase().split(SEPARATORS).filter(Boolean);
  const glued = tokens.length === 1 ? tokens[0].match(/^([A-Z]{2,4})(\d{1,4}[A-Z]?)$/) : null;
  if (glued) return { dept: glued[1], number: glued[2], words: [] };
  if (tokens.length === 2 && /^[A-Z]{2,4}$/.test(tokens[0]) && /^\d{1,4}[A-Z]?$/.test(tokens[1])) {
    return { dept: tokens[0], number: tokens[1], words: [] };
  }
  if (tokens.length === 1 && /^\d{1,4}[A-Z]?$/.test(tokens[0])) return { dept: null, number: tokens[0], words: [] };
  return { dept: null, number: null, words: tokens.slice(0, MAX_WORDS) };
}

/** Escapes `%`, `_` and `\` so user text is matched literally by `LIKE ? ESCAPE '\'`. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

/** Title with the same separators as `SEPARATORS` turned into spaces, padded so every word has a space on both sides. */
const TITLE_WORDS_SQL =
  "(' ' || REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(UPPER(class_desc), '-', ' '), '/', ' '), ',', ' '), ':', ' '), ';', ' '), '(', ' '), ')', ' '), '&', ' '), '.', ' ') || ' ')";
const LIKE = "LIKE ? ESCAPE '\\'";

export interface SearchSql {
  where: string[];
  params: (string | number)[];
  priority: string;
  priorityParams: string[];
}

/**
 * The WHERE/ORDER pieces for a parsed query. One SQL text for node:sqlite and D1. Every pattern is
 * escaped and uses `ESCAPE '\'`. Title rules: each word must start a word of the title ("math" finds
 * "Mathematics"), in any order; "1"-"9" match that digit or its roman numeral as a whole word
 * ("calculus 1" finds "Calculus I"); a 3-4 digit token next to other words is a course-number prefix;
 * a 2-4 letter word may also be the department ("csci programming").
 */
export function buildSearchSql({ dept, number, words }: ParsedQuery): SearchSql {
  const out: SearchSql = { where: [], params: [], priority: "", priorityParams: [] };
  if (dept && number) {
    out.where.push("dept_abbr = ?", `course_num ${LIKE}`);
    out.params.push(dept, `${escapeLike(number)}%`);
    out.priority = "CASE WHEN course_num = ? THEN 0 ELSE 1 END";
    out.priorityParams.push(number);
  } else if (number) {
    out.where.push(`course_num ${LIKE}`);
    out.params.push(`${escapeLike(number)}%`);
  } else if (words.length > 0) {
    const multi = words.length > 1;
    for (const w of words) {
      if (multi && /^\d{3,4}[A-Z]?$/.test(w)) {
        out.where.push(`course_num ${LIKE}`);
        out.params.push(`${escapeLike(w)}%`);
      } else if (/^[1-9]$/.test(w)) {
        out.where.push(`(${TITLE_WORDS_SQL} ${LIKE} OR ${TITLE_WORDS_SQL} ${LIKE})`);
        out.params.push(`% ${w} %`, `% ${ROMAN[Number(w)]} %`);
      } else if (/^[A-Z]{2,4}$/.test(w)) {
        out.where.push(`(dept_abbr = ? OR ${TITLE_WORDS_SQL} ${LIKE})`);
        out.params.push(w, `% ${escapeLike(w)}%`);
      } else {
        out.where.push(`${TITLE_WORDS_SQL} ${LIKE}`);
        out.params.push(`% ${escapeLike(w)}%`);
      }
    }
    // A lone department ("math") lists that department first; otherwise titles starting with the first word come first.
    if (!multi && /^[A-Z]{2,4}$/.test(words[0])) {
      out.priority = `CASE WHEN dept_abbr = ? THEN 0 WHEN ${TITLE_WORDS_SQL} ${LIKE} THEN 1 ELSE 2 END`;
      out.priorityParams.push(words[0], ` ${escapeLike(words[0])}%`);
    } else {
      out.priority = `CASE WHEN ${TITLE_WORDS_SQL} ${LIKE} THEN 0 ELSE 1 END`;
      out.priorityParams.push(` ${escapeLike(words[0])}%`);
    }
  }
  return out;
}

/**
 * Text search, optionally narrowed by B8 filters. With filters, the query may be empty ("every Fall
 * 1xxx course"). `libEdGroups` holds the CourseDog course group ids carrying `filters.libEd`,
 * resolved by the caller from the UMN catalog.
 */
export async function searchCourses(
  raw: string,
  limit = 50,
  filters: SearchFilters = {},
  libEdGroups?: Set<string>,
): Promise<CourseSummary[]> {
  // SQLite treats a negative LIMIT as "no limit", so never pass one through.
  const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 50;
  const { dept, number, words } = parseQuery(raw);
  const filtered = hasFilters(filters);
  if (!dept && !number && words.length === 0 && !filtered) return [];

  const { where: textWhere, params: textParams, priority, priorityParams } = buildSearchSql({ dept, number, words });
  const where: string[] = ["campus = ?", ...textWhere];
  const params: (string | number)[] = [CAMPUS];
  if (filters.dept) {
    where.push("dept_abbr = ?");
    params.push(filters.dept);
  }
  params.push(...textParams);

  const rows = await (await catalog()).all<CourseRow & { courseGroupId: string | null }>(
    `SELECT id, dept_abbr, course_num, class_desc, cred_min, cred_max, courseGroupId
       FROM classdistribution
       WHERE ${where.join(" AND ")}
       ORDER BY ${priority ? `${priority}, ` : ""}dept_abbr, CAST(course_num AS INTEGER), course_num
       ${filtered ? "" : "LIMIT ?"}`,
    ...params,
    ...priorityParams,
    ...(filtered ? [] : [safeLimit]),
  );
  if (!filtered) return rows.map(toSummary);

  const facts = await courseFacts();
  const only = filters.courseIds ? new Set(filters.courseIds) : null;
  const out: CourseSummary[] = [];
  for (const r of rows) {
    if (only && !only.has(r.id)) continue;
    if (filters.libEd && !(r.courseGroupId && libEdGroups?.has(r.courseGroupId))) continue;
    const f = facts.get(r.id);
    if (!f || !matchesFilters(f, filters)) continue;
    out.push(filters.season && f.limitedTerms !== null ? { ...toSummary(r), limitedHistory: f.limitedTerms } : toSummary(r));
    if (out.length === safeLimit) break;
  }
  return out;
}
