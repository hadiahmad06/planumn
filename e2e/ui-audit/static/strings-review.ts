/**
 * UI audit kind F, step 2: the reader (docs/agent/ui-audit-plan.md §5). Written by Hadi's Claude (Claude Code,
 * Sonnet 5.5), 2026-12-14.
 *
 *   node --experimental-strip-types e2e/ui-audit/static/strings-review.ts [rootDir]
 *
 * Reads `out/strings.json` (from strings.ts) and writes `out/strings-matrix.csv`, `out/strings.md`,
 * `out/findings-F.json` and `out/findings-F.md`.
 *
 * Two sources of verdicts. RULES run on every row, so they also run on old commits (the back-tests): developer
 * output, raw ids and HTTP statuses, singular/plural, and term labels built with `termLabel()` where the
 * semester can be prior credit. VERDICTS are what a person found reading every row at one commit; each is keyed
 * by file and a text fragment (not a line number), with the state in which the string is wrong.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Finding } from "../types.ts";
import type { StringRow } from "./strings.ts";

export const STATES = ["past", "current", "future", "prior", "imported", "signedOut", "signedIn", "onePrograms", "manyPrograms", "oneReport", "manyReports"] as const;
export type State = (typeof STATES)[number];
type Mark = "T" | "F" | "NA";

const TAG_COLUMNS: Record<string, State[]> = {
  "prior-credit": ["prior"],
  "term-state": ["past", "current", "future"],
  imported: ["imported"],
  "signed-in/out": ["signedOut", "signedIn"],
  programs: ["onePrograms", "manyPrograms"],
  reports: ["oneReport", "manyReports"],
};

/** Default marks from the heuristic states: unguarded text reads true everywhere; a guarded string is marked for the states its guard names. */
export function defaultMarks(row: StringRow): Record<State, Mark> {
  const marks = Object.fromEntries(STATES.map((s) => [s, "NA"])) as Record<State, Mark>;
  const tags = row.states.split(";").map((t) => t.replace(/\?$/, ""));
  if (tags.includes("always")) for (const s of STATES) marks[s] = "T";
  else {
    for (const t of tags) for (const s of TAG_COLUMNS[t] ?? []) marks[s] = "T";
    if (tags.every((t) => !TAG_COLUMNS[t])) for (const s of STATES) marks[s] = "T"; // guarded by something that is not a state axis
  }
  return marks;
}

export interface Verdict {
  file: string; // path suffix
  match: string; // substring of the string text (placeholders as `${…}`)
  severity: "defect" | "candidate";
  /** One line, for a person. */
  summary: string;
  /** The states in which the string is wrong or developer-facing. */
  wrongIn: State[];
  /** e.g. "dev" for developer output; shown in the markdown table. */
  flag?: string;
  /** Match the whole string, not a fragment. */
  exact?: boolean;
}

/** Rule hits the reader read in context and cleared, with the reason (so a rule hit is never silently dropped). */
export const CLEARED: Array<{ file: string; match: string; reason: string }> = [
  { file: "plan-editor/Schedule.tsx", match: "termLabel(", reason: "Add-semester slots and the year menu name terms that are not in the plan yet, so they cannot be the prior-credit semester." },
  { file: "plan-editor/AutofillButton.tsx", match: "termLabel(t)", reason: "Autofill only places courses after the current term; prior credit is never a target." },
  { file: "apas/ApasPlanStep.tsx", match: "termLabel(", reason: "Takes the first and last non-prior semester (kind !== \"prior\")." },
  { file: "marketing/PlanPreview.tsx", match: "label", reason: "The landing-page sample plan has no prior-credit semester." },
  { file: "requirements/AdmissionChecklist.tsx", match: "when(", reason: "The helper returns \"prior credit\" for prior credit before calling termLabel()." },
  { file: "apas/heldView.ts", match: "reports were for", reason: "sameProgramNotes only lists programs with count > 1, so the plural is always right." },
];

/**
 * Reader verdicts from reading all rows of the scan at this branch's base (56d5856, on v2/main as of a7bcd09, 2026-12-14). Strings I read and
 * found correct in every state they can appear in are not listed (the matrix defaults to T for them).
 */
export const VERDICTS: Verdict[] = [
  // --- false in a reachable state
  { file: "plan-editor/SemesterColumn.tsx", match: "Register for this semester…", severity: "defect", wrongIn: ["past"], summary: 'The "⋯" menu offers "Register for this semester…" on past semesters. The Register button is hidden there (canRegister needs the current term or later), the menu item only checks "not prior credit".' },
  { file: "extension/src/popup.js", match: "courses from your plan are held until the browser closes", severity: "defect", wrongIn: [], summary: 'Popup says "1 courses from your plan" after sending a one-course plan (no singular form).' },
  { file: "apas/ApasPlanStep.tsx", match: "courses matched the catalog.", severity: "defect", wrongIn: ["imported"], summary: '"1 courses matched the catalog." for an APAS report with a single matched course (no singular form).' },
  { file: "auth/UserMenu.tsx", match: "Choose how your plan looks and manage your account.", severity: "candidate", wrongIn: ["signedOut"], summary: 'Settings dialog subtitle promises account management; signed out, the dialog holds only Appearance and Display preferences (the account section needs an email).' },
  { file: "plan-editor/RegistrationDialog.tsx", match: "Register for ${label}", severity: "candidate", wrongIn: ["current"], summary: '"Register for <this term>" is offered for the in-progress term (canRegister is current term or later); classes have started, so it is add/drop, not registration.' },
  { file: "plan-editor/DisplaySettingsForm.tsx", match: "Years before the current semester collapse into one row", severity: "candidate", wrongIn: ["current"], summary: '"Years before the current semester collapse into one row" is not what happens: only years whose terms are all before the current term are hidden, and they become an "N earlier years hidden" line with a Show link, not a row. The academic year that contains the current semester is never hidden.' },
  // --- developer output
  { file: "apas/ParsedAudit.tsx", match: "R", exact: true, severity: "candidate", wrongIn: [], flag: "dev", summary: 'A bare bold "R" marks required courses in the APAS reading, with no legend (the APAS report\'s own code).' },
  { file: "plans/PlanRow.tsx", match: "scheduled minimum credits", severity: "candidate", wrongIn: [], flag: "dev", summary: '"N scheduled minimum credits" and "course entries"/"placeholder slots" on My Plans rows read like internal terms; students say courses, credits, and placeholders.' },
  { file: "plans/PlanComparison.tsx", match: "course entries ·", severity: "candidate", wrongIn: [], flag: "dev", summary: '"course entries · placeholder slots" counts on the compare page (internal wording).' },
  { file: "plans/PlanComparison.tsx", match: "their generated IDs are ignored", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Compare help text explains "generated IDs" of placeholder slots (implementation detail).' },
  { file: "plans/PlanComparison.tsx", match: "Course ID ${entry.id}", severity: "candidate", wrongIn: [], flag: "dev", summary: '"Course ID 12345" shown when catalog details are missing (an internal id, not a course code).' },
  { file: "sharing/SharedPlan.tsx", match: "Course ID ${entry.id}", severity: "candidate", wrongIn: ["signedOut"], flag: "dev", summary: 'Shared snapshot shows "Course ID 12345" for a course the catalog lookup could not resolve; the viewer is usually signed out and cannot act on an id.' },
  { file: "sharing/SharedPlan.tsx", match: "The complete link must include everything after the # character.", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Error text for a broken share link talks about "the # character" (technical).' },
  { file: "export/advisorPdf.ts", match: "ID ${entry.id}", severity: "candidate", wrongIn: [], flag: "dev", summary: 'The advisor PDF prints "ID 12345" for a course missing from the catalog (internal id; an advisor cannot look it up).' },
  { file: "plan-editor/AutofillButton.tsx", match: "Course ${id}", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Autofill list falls back to "Course 12345" (internal id) when course details have not loaded.' },
  { file: "minors/MinorFinder.tsx", match: "Minor search failed (${res.status})", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Rendered error "Minor search failed (500)": an HTTP status in student-facing text.' },
  { file: "libed/useLibEd.ts", match: "Lib Ed lookup failed (${res.status})", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Rendered error "Lib Ed lookup failed (500)": an HTTP status in student-facing text.' },
  { file: "requirements/programStore.ts", match: "couldn't load this program (error ${res.status})", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Rail error "…couldn\'t load this program (error 500)": an HTTP status in student-facing text.' },
  { file: "search/useCourseSearch.ts", match: "Search failed (${res.status}).", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Course search error "Search failed (500)": an HTTP status in student-facing text.' },
  { file: "catalog/courseCache.ts", match: "GET /api/courses failed", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Thrown message "GET /api/courses failed: 500" names an API path; check whether any caller shows `error.message` (the error screen shows a reference, the cache callers swallow it).' },
  { file: "errors/ErrorCheck.tsx", match: "This button throws an error inside a client component", severity: "candidate", wrongIn: [], flag: "dev", summary: '/info/error-check and /info/error-check/server are public routes whose copy is developer-facing ("This button throws an error…").' },
  { file: "app/info/privacy/page.tsx", match: "when enabled by the project operators", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Privacy page says account deletion is available "when enabled by the project operators", and calls the product "the Planumn rebuild" (internal framing).' },
  // --- "e.g." examples
  { file: "plan-editor/PlaceholderDialog.tsx", match: "e.g. CSCI 3xxx elective", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Placeholder text "e.g. CSCI 3xxx elective" is an example, which some students type in as the name.' },
  { file: "plan-editor/AutofillButton.tsx", match: "(e.g. optional elective credits)", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Autofill help says "(e.g. optional elective credits)": an example in the explanation of rules.' },
  { file: "search/SearchBox.tsx", match: "Search courses: csci 2041, discrete structures…", severity: "candidate", wrongIn: [], flag: "dev", summary: 'Search placeholder gives two example queries ("csci 2041, discrete structures…").' },
  // --- counts with singular edge
  { file: "preview/GradeCharts.tsx", match: "letter grades", severity: "candidate", wrongIn: [], summary: '"1 letter grades" for a course with a single recorded grade (no singular form).' },
  { file: "minors/MinorFinder.tsx", match: "of your courses count:", severity: "candidate", wrongIn: ["onePrograms"], summary: '"1 of your courses count: CSCI 1133" (verb agrees with the plural, not the 1).' },
];

export interface Rule { id: string; severity: "defect" | "candidate"; test: (r: StringRow) => string | null; flag?: string }

/** Rules that run on any commit. They are what the back-tests use. */
export const RULES: Rule[] = [
  {
    // #242: "26 course codes found (e.g. "CSCI 2041" counted once)": an internal count plus an example in one line.
    id: "dev-count-example", severity: "defect", flag: "dev",
    test: (r) => (/\$\{[^}]+\}/.test(r.text) && /\((e\.g\.|i\.e\.)|counted once|\be\.g\. "/i.test(r.text) ? 'An internal count followed by an "e.g." example in the same line reads as developer output.' : null),
  },
  {
    // #243: a plan semester named with `termLabel()` shows the placeholder term stored for prior credit ("Summer 2022").
    id: "term-label-prior", severity: "candidate",
    test: (r) => {
      if (!/src\/features\//.test(r.file)) return null;
      const hay = r.text + " " + r.src;
      if (!/(^|[^a-zA-Z])termLabel\(/.test(hay)) return null;
      if (/finalTerm|placements|SAMPLE_|planTermLabel/.test(hay)) return null;
      return "Names a plan semester with termLabel(); the prior-credit semester stores a placeholder term code (it showed as \"Summer 2022\"). Use planTermLabel()/semesterTitle().";
    },
  },
  {
    // A word for one phase of a term next to a guard for another ("Locked (taken)" on a registered term).
    id: "state-word-vs-guard", severity: "defect",
    test: (r) => (/\btaken\b/i.test(r.text) && /\b(isFuture|future|registered|upcoming)\b/.test(r.guard) && !/\b(isPast|past)\b/.test(r.guard) ? 'Says "taken" where the guard is a future/registered term.' : null),
  },
  {
    id: "raw-id", severity: "candidate", flag: "dev",
    test: (r) => (/\b(Course ID|ID|Course) \$\{[^}]*\bid\b[^}]*\}/.test(r.text) ? "Shows an internal numeric id where a course code should be." : null),
  },
  {
    id: "http-status", severity: "candidate", flag: "dev",
    test: (r) => (/\$\{[^}]*\.status\}/.test(r.text) && /fail|error/i.test(r.text) && !/^(GET|POST)\b/.test(r.text) ? "Includes an HTTP status code in text that may reach the page." : null),
  },
  {
    id: "plural-no-singular", severity: "candidate",
    test: (r) => (/^\$\{[^}]*(\.length|count|total|matched)[^}]*\} (courses|reports|credits|terms|years|semesters|plans|audits|slots|entries|parts)\b/.test(r.text) && !/ \? |=== 1/.test(r.guard + r.text) ? "A count followed by a plural noun with no singular branch." : null),
  },
];

const csv = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
const matches = (r: StringRow, v: Verdict) => r.file.endsWith(v.file) && (v.exact ? r.text === v.match : r.text.includes(v.match));
const cleared = (r: StringRow) => CLEARED.find((c) => r.file.endsWith(c.file) && (r.text + " " + r.src).includes(c.match));

export interface Reviewed {
  row: StringRow;
  marks: Record<State, Mark>;
  flags: string[]; // rule ids and "dev"
  notes: string[];
  finding?: { severity: "defect" | "candidate"; summary: string };
}

export function review(rows: StringRow[], verdicts: Verdict[] = VERDICTS, rules: Rule[] = RULES): Reviewed[] {
  return rows.map((row) => {
    const marks = defaultMarks(row);
    const flags: string[] = [];
    const notes: string[] = [];
    let finding: Reviewed["finding"];
    const set = (sev: "defect" | "candidate", summary: string, force = false) => {
      if (!finding || force || (finding.severity === "candidate" && sev === "defect")) finding = { severity: sev, summary };
      notes.push(summary);
    };
    const clear = cleared(row);
    for (const rule of rules) {
      const hit = rule.test(row);
      if (!hit) continue;
      if (clear) { notes.push("cleared: " + clear.reason); flags.push("cleared"); continue; }
      flags.push(rule.id);
      if (rule.flag) flags.push(rule.flag);
      set(rule.severity, hit);
    }
    for (const v of verdicts) {
      if (!matches(row, v)) continue;
      if (v.flag) flags.push(v.flag);
      for (const s of v.wrongIn) marks[s] = "F";
      set(v.severity, v.summary, true);
    }
    return { row, marks, flags: [...new Set(flags)], notes, finding };
  });
}

export function toFindings(reviewed: Reviewed[]): Finding[] {
  return reviewed.filter((x) => x.finding).map((x) => ({
    kind: "F" as const,
    summary: x.finding!.summary,
    cell: "static",
    severity: x.finding!.severity,
    where: { selector: `${x.row.file}:${x.row.line} ${x.row.component}`, text: x.row.text.slice(0, 80) },
    data: { states: x.row.states, guard: x.row.guard.slice(0, 120), flags: x.flags.join(","), falseIn: STATES.filter((s) => x.marks[s] === "F").join(",") },
  }));
}

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/`/g, "'");
export function matrixCsv(reviewed: Reviewed[]): string {
  return ["file,line,text,component," + STATES.join(",") + ",flags", ...reviewed.map((x) => [x.row.file, x.row.line, x.row.text, x.row.component, ...STATES.map((s) => x.marks[s]), x.flags.join(";")].map(csv).join(","))].join("\n") + "\n";
}
export function stringsMarkdown(reviewed: Reviewed[]): string {
  const out = ["# UI audit F: user-visible strings", "", `${reviewed.length} rows. Marks: T read true in that state, F false, NA not shown in that state. Heuristic states come from the guards around the string; flagged rows have a finding.`, "", "| file:line | string | component | states (guess) | falseIn | flags |", "|---|---|---|---|---|---|"];
  for (const x of reviewed) out.push(`| ${esc(x.row.file)}:${x.row.line} | ${esc(x.row.text.slice(0, 120))} | ${esc(x.row.component)} | ${esc(x.row.states)} | ${STATES.filter((s) => x.marks[s] === "F").join(", ")} | ${x.flags.join(", ")} |`);
  return out.join("\n") + "\n";
}
export function findingsMarkdown(findings: Finding[]): string {
  const by = new Map<string, Finding[]>();
  for (const f of findings) { const c = (f.where.selector ?? "").split(" ").pop() ?? "?"; (by.get(c) ?? by.set(c, []).get(c)!).push(f); }
  const out = ["# UI audit F: findings", ""];
  for (const sev of ["defect", "candidate"] as const) {
    const list = findings.filter((f) => f.severity === sev);
    out.push(`## ${sev} (${list.length})`, "");
    const comps = new Map<string, Finding[]>();
    for (const f of list) { const c = (f.where.selector ?? "").split(" ").slice(1).join(" ") || "?"; (comps.get(c) ?? comps.set(c, []).get(c)!).push(f); }
    for (const [c, fs] of [...comps].sort()) {
      out.push(`### ${c}`);
      for (const f of fs) out.push(`- \`${(f.where.selector ?? "").split(" ")[0]}\` ${f.summary}${f.data?.falseIn ? ` (wrong when: ${f.data.falseIn})` : ""}`);
      out.push("");
    }
  }
  return out.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = process.argv[2] ?? process.cwd();
  const outDir = path.join(root, "e2e/ui-audit/out");
  mkdirSync(outDir, { recursive: true });
  const rows = JSON.parse(readFileSync(path.join(outDir, "strings.json"), "utf8")) as StringRow[];
  const reviewed = review(rows);
  const findings = toFindings(reviewed);
  writeFileSync(path.join(outDir, "strings-matrix.csv"), matrixCsv(reviewed));
  writeFileSync(path.join(outDir, "strings.md"), stringsMarkdown(reviewed));
  writeFileSync(path.join(outDir, "findings-F.json"), JSON.stringify(findings, null, 1));
  writeFileSync(path.join(outDir, "findings-F.md"), findingsMarkdown(findings));
  const orphan = VERDICTS.filter((v) => !rows.some((r) => matches(r, v)));
  console.log(`${findings.length} findings (${findings.filter((f) => f.severity === "defect").length} defects) from ${rows.length} rows`);
  if (orphan.length) console.log("verdicts with no matching row:", orphan.map((v) => v.file + ": " + v.match).join(" | "));
}
