/**
 * UI audit kind G: settings inventory (docs/agent/ui-audit-plan.md §5). Written by Hadi's Claude (Claude Code,
 * Sonnet 5.5), 2026-12-14. Judgement kind: findings are candidates for Hadi.
 *
 *   node --experimental-strip-types e2e/ui-audit/static/settings.ts [rootDir]
 *
 * The inventory is data, written by reading the code (each `where` names the file that renders it). The script
 * checks the parts that can be checked: every field of the display-settings store has a setter used by a
 * component (or it is reported as "in the store, no UI"), every place named in the inventory still contains its
 * label text, and the non-persisting toggles still hold their state in `useState`. Output: `out/settings-G.md`
 * and `out/findings-G.json`.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import type { Finding } from "../types.ts";

export interface Place { where: string; file: string; text: string; how: string }
export interface Setting {
  id: string;
  name: string;
  /** Where the value lives. */
  storage: string;
  persists: boolean;
  places: Place[];
  /** Places a student would plausibly look, and why. A gap is an expected place with no entry in `places`. */
  expected: Array<{ where: string; why: string }>;
  notes?: string;
}

const VIEW: Omit<Place, "text" | "how"> = { where: "View popover (plan editor, status row)", file: "src/features/plan-editor/DisplaySettingsForm.tsx" };
const VIEW_THEME: Omit<Place, "text" | "how"> = { where: "View popover (plan editor, status row)", file: "src/features/plan-editor/ViewOptions.tsx" };
const SETTINGS: Omit<Place, "text" | "how"> = { where: "Account menu > Settings dialog", file: "src/features/auth/Settings.tsx" };

export const INVENTORY: Setting[] = [
  {
    id: "theme", name: "Theme (light / dark / system)", storage: "localStorage `planumn:theme` (own key, own store)", persists: true,
    places: [
      { ...VIEW_THEME, text: "ThemeSegmentedControl", how: "segmented Light / Dark / System" },
      { ...SETTINGS, text: "ThemeSettings", how: "Appearance radios" },
    ],
    expected: [
      { where: "Account menu (direct item)", why: "Most apps put appearance one click from the avatar; here it is Account > Settings > Appearance, two clicks and a dialog." },
      { where: "Pages without the account menu: /share, /plan/import (transcript), /plan/apas, /auth sign-in, error pages", why: "A student on a shared snapshot or import page at night cannot change the theme without leaving: only pages that render <UserMenu> (home, info, My Plans, compare, editor) reach Settings." },
      { where: "Mobile editor: More menu", why: "On narrow screens \"View options\" scrolls to the View row and focuses it; theme is two taps further." },
    ],
    notes: "Reported by Hadi as #7 (View menu had no light/dark); #253 added it to View. Settings and View both write the same key and stay in sync (THEME_EVENT).",
  },
  {
    id: "colorKey", name: "Color courses by (department / level / none)", storage: "display-settings store (localStorage `planumn:display-settings`)", persists: true,
    places: [
      { ...VIEW, text: "Color courses by", how: "radio group" },
      { ...SETTINGS, text: "Display preferences", how: "same form" },
    ],
    expected: [{ where: "Course card or semester menu", why: "Students ask \"what do the colors mean?\" at the card; there is no legend or shortcut to this setting there." }],
  },
  {
    id: "layout", name: "Layout (years as rows / seasons as rows)", storage: "display-settings store", persists: true,
    places: [
      { ...VIEW, text: "Layout", how: "radio group, hidden below md" },
      { ...SETTINGS, text: "Display preferences", how: "same form, hidden below md" },
    ],
    expected: [{ where: "Next to the schedule (header of the grid)", why: "Hadi calls the transposed layout \"one year per column\"; the setting says \"Seasons as rows\". Two names for one thing, and the setting is only in View/Settings." }],
    notes: "Below md the control is hidden and `mobile` forces the years layout (Schedule.tsx), so a layout chosen on desktop is ignored, not shown, on a phone.",
  },
  {
    id: "hiddenSeasons", name: "Show semesters (Fall / Spring / Summer)", storage: "display-settings store", persists: true,
    places: [
      { ...VIEW, text: "Show semesters", how: "three checkboxes" },
      { ...SETTINGS, text: "Display preferences", how: "same form" },
    ],
    expected: [
      { where: "Autofill dialog (\"Use summer terms\")", why: "Autofill has its own summer checkbox, default off, that is not tied to Show semesters > Summer: two summer switches, neither mentions the other." },
    ],
  },
  {
    id: "hidePastYears", name: "Hide past years", storage: "display-settings store", persists: true,
    places: [
      { ...VIEW, text: "Hide past years", how: "checkbox" },
      { ...SETTINGS, text: "Display preferences", how: "same form" },
      { where: "Schedule: \"N earlier years hidden\" line", file: "src/features/plan-editor/Schedule.tsx", text: "Show", how: "Show link turns it off" },
    ],
    expected: [],
  },
  {
    id: "collapsedYears", name: "Collapse / expand academic years", storage: "display-settings store (`collapsedYears`)", persists: true,
    places: [
      { where: "Schedule: per-year chevron and \"Collapse all years\" / \"Expand all years\"", file: "src/features/plan-editor/Schedule.tsx", text: "Collapse all years", how: "buttons above the grid" },
    ],
    expected: [{ where: "View popover", why: "View has \"Hide past years\" (which also removes rows) but not collapse/expand, so students who look in View for \"fewer rows\" find only half of the controls. Not in Settings either." }],
  },
  {
    id: "collapsedPrograms", name: "Collapse / expand a program in the requirements rail", storage: "display-settings store (`collapsedPrograms`)", persists: true,
    places: [{ where: "Requirements rail: program heading toggle", file: "src/features/requirements/RequirementsRail.tsx", text: "Clear the filter to collapse this program", how: "heading button" }],
    expected: [{ where: "View popover", why: "No \"collapse all programs\" anywhere; with two majors and a minor a student collapses each one by hand on every plan (the setting is shared across plans, which the UI never says)." }],
  },
  {
    id: "openTools", name: "Open / collapse a rail tool (Double-dip finder, Liberal Education coverage, Prerequisite chain, Minor finder)", storage: "display-settings store (`openTools`)", persists: true,
    places: [{ where: "Requirements rail: each tool's heading toggle, and the Tools strip buttons (which open one)", file: "src/features/libed/LibEdCoverage.tsx", text: "Liberal Education (Twin Cities)", how: "heading button" }],
    expected: [{ where: "View popover", why: "Tools start collapsed and the choice is remembered per browser (shared across plans), which the UI never says; no \"collapse all tools\"." }],
  },
  {
    id: "hideDone", name: "Hide completed requirements", storage: "component state (`useState`) in RequirementsRail", persists: false,
    places: [{ where: "Requirements rail: checkbox under the filter", file: "src/features/requirements/RequirementsRail.tsx", text: "Hide completed requirements", how: "checkbox, only with programs" }],
    expected: [{ where: "View popover / Settings", why: "It is a view preference like Hide past years, but lives only in the rail, and resets to off on every page load or plan switch." }],
    notes: "UI toggle that does not persist.",
  },
  {
    id: "autofillOptions", name: "Autofill options (credits per semester, summer terms, hold upper-division out of year one)", storage: "component state (`useState`) in AutofillButton", persists: false,
    places: [{ where: "Autofill dialog", file: "src/features/plan-editor/AutofillButton.tsx", text: "credits per semester", how: "number + two checkboxes" }],
    expected: [{ where: "Settings (as defaults)", why: "A student who always wants 12 credits and no summers re-enters them on every open; the dialog resets to 15 / off / on." }],
    notes: "UI toggles that do not persist.",
  },
  {
    id: "bannerOff", name: "Browser-plan banner: \"Don't show this again\"", storage: "localStorage `planumn:banner-off:v1`", persists: true,
    places: [{ where: "Banner on a plan saved in the browser", file: "src/features/plans/BrowserPlanCues.tsx", text: "show this again", how: "link under the banner" }],
    expected: [{ where: "Settings", why: "Once chosen there is no way to turn the reminder back on short of clearing site data; a student who dismissed it before understanding \"only saved in your browser\" cannot undo it." }],
    notes: "A setting with a one-way switch.",
  },
  {
    id: "extensionOverlay", name: "APAS overlay on/off (extension)", storage: "extension `storage.local` (enabled) and `storage.session` (plan)", persists: true,
    places: [
      { where: "Extension popup: \"Show my planu.mn plan on APAS audit pages\"", file: "extension/src/popup.html", text: "Show my planu.mn plan on APAS audit pages", how: "switch" },
      { where: "Extension popup: \"Forget the plan I sent\"", file: "extension/src/popup.html", text: "Forget the plan I sent", how: "button" },
      { where: "APAS page overlay chip: \"Turn off\"", file: "extension/src/inject.js", text: "Turn off", how: "button on the chip" },
      { where: "Plan editor: \"Send plan to APAS overlay\"", file: "src/features/apas/SendPlanButton.tsx", text: "Send plan to APAS overlay", how: "button (flag-gated)" },
    ],
    expected: [{ where: "planu.mn Settings", why: "A student who sent a plan cannot see, from planu.mn, that the extension holds it or turn the overlay off; the popup needs a toolbar click that students may not know to make (the popup is where the on/off lives, the sending is on planu.mn)." }],
  },
  {
    id: "extensionTheme", name: "Extension popup appearance", storage: "none (CSS `prefers-color-scheme`)", persists: false,
    places: [{ where: "OS appearance only", file: "extension/src/popup.html", text: "prefers-color-scheme", how: "automatic" }],
    expected: [{ where: "Follow the planu.mn theme choice", why: "A student on the dark theme in planu.mn on a light OS gets a light popup, and the reverse; the popup and the APAS overlay chip (hard-coded white) ignore the choice made in View/Settings." }],
  },
  {
    id: "deleteAccount", name: "Delete account", storage: "server", persists: true,
    places: [{ ...SETTINGS, text: "Delete account", how: "section, signed-in only" }],
    expected: [],
    notes: "Reachable only from the Settings dialog; the privacy page names it (\"Account deletion is available in Settings\").",
  },
  {
    id: "catalogHistory", name: "Catalog check history (remember / reset)", storage: "localStorage (catalog-changes)", persists: true,
    places: [{ where: "Plan header: Catalog updates dialog", file: "src/features/catalog-changes/CatalogUpdates.tsx", text: "Reset catalog check history", how: "button inside the dialog" }],
    expected: [],
  },
];

const dirOf = (root: string, d: string) => path.join(root, d);
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e) && !/\.test\./.test(e)) out.push(p);
  }
  return out;
}

/** Fields of `DisplaySettingsState` and the setter/toggle each is changed with, read from the interface with the compiler API. */
export function storeFields(root: string): Array<{ field: string; setters: string[] }> {
  const file = path.join(root, "src/features/plan-editor/displaySettings.ts");
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const props: string[] = [];
  sf.forEachChild((n) => {
    if (ts.isInterfaceDeclaration(n) && n.name.text === "DisplaySettingsState") for (const m of n.members) if ((ts.isPropertySignature(m) || ts.isMethodSignature(m)) && ts.isIdentifier(m.name)) props.push(m.name.text);
  });
  const fns = props.filter((p) => /^(set|toggle)[A-Z]/.test(p));
  const data = props.filter((p) => !fns.includes(p));
  return data.map((field) => {
    const cap = field[0].toUpperCase() + field.slice(1);
    const stem = cap.replace(/s$/, "");
    const own = field === "collapsedYears" ? /^(toggleYear|setCollapsedYears)$/ : field === "collapsedPrograms" ? /^toggleProgram$/ : field === "openTools" ? /^setToolOpen$/ : null;
    return { field, setters: fns.filter((f) => (own ? own.test(f) : f === "set" + cap || f === "set" + stem)) };
  });
}

export function check(root: string) {
  const tsx = walk(dirOf(root, "src/features")).filter((f) => /\.tsx$/.test(f) && !/displaySettings\.ts$/.test(f));
  const sources = tsx.map((f) => readFileSync(f, "utf8"));
  const problems: string[] = [];
  const noUi: string[] = [];
  const fields = storeFields(root);
  for (const { field, setters } of fields) {
    const used = setters.some((s) => sources.some((src) => src.includes(s)));
    if (!used) noUi.push(field);
  }
  const store = readFileSync(path.join(root, "src/features/plan-editor/displaySettings.ts"), "utf8");
  if (!/persist\(/.test(store)) problems.push("display-settings store no longer uses persist(): every store setting would stop persisting");
  for (const s of INVENTORY) for (const p of s.places) {
    let src = "";
    try { src = readFileSync(path.join(root, p.file), "utf8"); } catch { problems.push(`${s.id}: ${p.file} not found`); continue; }
    if (!src.includes(p.text)) problems.push(`${s.id}: "${p.text}" no longer in ${p.file} (inventory is stale)`);
  }
  const rail = readFileSync(path.join(root, "src/features/requirements/RequirementsRail.tsx"), "utf8");
  if (!/const \[hideDone, setHideDone\] = useState/.test(rail)) problems.push("hideDone: no longer useState (update persists flag)");
  const autofill = readFileSync(path.join(root, "src/features/plan-editor/AutofillButton.tsx"), "utf8");
  if (!/const \[cap, setCap\] = useState/.test(autofill)) problems.push("autofillOptions: no longer useState (update persists flag)");
  return { fields, noUi, problems };
}

export function report(root: string): { md: string; findings: Finding[] } {
  const { fields, noUi, problems } = check(root);
  const findings: Finding[] = [];
  const add = (summary: string, where: string, text?: string) => findings.push({ kind: "G", severity: "candidate", cell: "static", summary, where: { selector: where, text } });
  const md: string[] = ["# UI audit G: settings inventory", "", "> Hadi's Claude (Claude Code, Sonnet 5.5), 2026-12-14. Generated by `e2e/ui-audit/static/settings.ts`; gaps are candidates for Hadi, not defects.", ""];
  md.push("| setting | where it lives | persists | places it is changeable | places a student would look that lack it |", "|---|---|---|---|---|");
  for (const s of INVENTORY) {
    md.push(`| ${s.name} | ${s.storage} | ${s.persists ? "yes" : "**no**"} | ${s.places.map((p) => `${p.where} (${p.how})`).join("; ")} | ${s.expected.map((e) => e.where).join("; ") || "none found"} |`);
    for (const e of s.expected) add(`${s.name}: not available in ${e.where}. ${e.why}`, s.places[0].file, s.name);
    if (!s.persists && s.id !== "extensionTheme") add(`${s.name}: a UI toggle that does not persist (${s.storage}); resets on reload.`, s.places[0].file, s.name);
  }
  md.push("", "## Display-settings store (`src/features/plan-editor/displaySettings.ts`)", "", "| field | setters | has UI |", "|---|---|---|");
  for (const f of fields) md.push(`| ${f.field} | ${f.setters.join(", ") || "none"} | ${noUi.includes(f.field) ? "**no**" : "yes"} |`);
  if (noUi.length) for (const f of noUi) add(`Store field \`${f}\` has no UI that changes it.`, "src/features/plan-editor/displaySettings.ts", f);
  md.push("", noUi.length ? `Store fields with no UI: ${noUi.join(", ")}.` : "Every store field is changeable from a component (none are store-only).");
  md.push("", "## Cross-cutting gaps", "");
  const cross = [
    "Display preferences and theme are per browser (localStorage). A signed-in student on a second device starts from defaults; the theme caption says \"saved only in this browser\" but the View popover and Display preferences section do not.",
    "Settings dialog subtitle reads \"Choose how your plan looks and manage your account\" for signed-out students, who have nothing to manage there (see F findings).",
    "The View popover and Settings dialog render the same form (parity), but the plan header More menu on mobile only offers \"View options\" (scroll to the row), not the settings themselves.",
  ];
  for (const c of cross) { md.push(`- ${c}`); add(c, "src/features/auth/Settings.tsx"); }
  if (problems.length) { md.push("", "## Inventory problems (fix the inventory)", "", ...problems.map((p) => `- ${p}`)); }
  return { md: md.join("\n") + "\n", findings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = process.argv[2] ?? process.cwd();
  const outDir = path.join(root, "e2e/ui-audit/out");
  mkdirSync(outDir, { recursive: true });
  const { md, findings } = report(root);
  writeFileSync(path.join(outDir, "settings-G.md"), md);
  writeFileSync(path.join(outDir, "findings-G.json"), JSON.stringify(findings, null, 1));
  console.log(`${INVENTORY.length} settings, ${findings.length} findings`);
  const { problems } = check(root);
  if (problems.length) { console.log("inventory problems:\n" + problems.join("\n")); process.exitCode = 1; }
}
