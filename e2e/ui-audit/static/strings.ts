/**
 * UI audit kind F, step 1 (docs/agent/ui-audit-plan.md §5): extract every user-visible string.
 * Written by Hadi's Claude (Claude Code, Sonnet 5.5), 2026-12-14.
 *
 *   node --experimental-strip-types e2e/ui-audit/static/strings.ts [outDir]
 *
 * Uses the TypeScript compiler API (no new dependencies). Writes `strings.csv` (and `strings.json`) to
 * `e2e/ui-audit/out/`. The reader step (marking each row per state) is `strings-review.ts`.
 *
 * What counts as user-visible: JSX text, string/template literals in rendering JSX attributes (aria-label,
 * title, placeholder, alt, label, ...), literals inside JSX `{...}` children, literals passed to user-facing
 * helpers (announce*, setError, setMessage, toast/notice helpers, new Error), literals under UI-ish object keys
 * (label, title, description, message, ...), and, as a lower-confidence "prose" tier, any other literal that
 * reads like a sentence. Ignored: className, ids, test ids, data-*, aria-controls, imports, URLs, CSS, console
 * and log calls, object keys, comparisons, type-level literals.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export interface StringRow {
  file: string;
  line: number;
  text: string; // `${expr}` placeholders for template expressions
  component: string;
  via: string; // how it was recognised: jsx-text, attr:aria-label, call:announce, key:label, prose
  guard: string; // the conditions that gate this node, joined by " && "
  states: string; // heuristic states, ";"-separated
  src: string; // where `${identifier}` placeholders come from, e.g. "label=termLabel(semester.index)"
}

const RENDER_ATTRS = new Set([
  "aria-label", "aria-description", "aria-valuetext", "title", "placeholder", "alt", "label", "description", "heading",
  "text", "message", "hint", "helper", "helpText", "tooltip", "caption", "legend", "summary", "emptyText", "error",
  "confirmLabel", "cancelLabel", "buttonLabel", "subtitle", "name", "children",
]);
const NEVER_ATTRS = new Set(["className", "class", "id", "key", "href", "src", "type", "role", "htmlFor", "for", "style", "rel", "target", "method", "action", "autoComplete", "inputMode", "pattern", "viewBox", "d", "fill", "stroke", "xmlns", "width", "height"]);
const UI_KEYS = new Set([
  "label", "title", "description", "message", "text", "heading", "hint", "tooltip", "placeholder", "error", "summary",
  "subtitle", "caption", "help", "helpText", "note", "reason", "detail", "name", "aria", "ariaLabel", "emptyText", "body", "cta", "confirm",
]);
const CALLS = /^(announce\w*|toast\w*|notify\w*|notice\w*|alert|setError|setMessage|setNotice|setStatus|setErr|showError|showToast|setBanner|setHint|confirm|prompt)$/;

const hasLetter = (s: string) => /[A-Za-z]/.test(s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function literalText(n: ts.Node, sf: ts.SourceFile): string | null {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
  if (ts.isTemplateExpression(n)) {
    let s = n.head.text;
    for (const sp of n.templateSpans) s += "${" + oneLine(sp.expression.getText(sf)).slice(0, 60) + "}" + sp.literal.text;
    return s;
  }
  return null;
}

/** Literals reachable as "the value" of an expression: through ?:, ||, ??, &&, parentheses, `as`. */
function valueLiterals(n: ts.Node, sf: ts.SourceFile, out: ts.Node[] = []): ts.Node[] {
  if (literalText(n, sf) !== null) out.push(n);
  else if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) valueLiterals(n.expression, sf, out);
  else if (ts.isConditionalExpression(n)) { valueLiterals(n.whenTrue, sf, out); valueLiterals(n.whenFalse, sf, out); }
  else if (ts.isBinaryExpression(n)) {
    const k = n.operatorToken.kind;
    if (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken) { valueLiterals(n.left, sf, out); valueLiterals(n.right, sf, out); }
    else if (k === ts.SyntaxKind.AmpersandAmpersandToken) valueLiterals(n.right, sf, out);
    else if (k === ts.SyntaxKind.PlusToken) { valueLiterals(n.left, sf, out); valueLiterals(n.right, sf, out); }
  }
  return out;
}

/** `const name = <init>` in the nearest enclosing scope that declares it. */
function resolveIdent(name: string, from: ts.Node, sf: ts.SourceFile): string | null {
  for (let p: ts.Node | undefined = from.parent; p; p = p.parent) {
    const stmts = ts.isBlock(p) || ts.isSourceFile(p) ? p.statements : ts.isCaseClause(p) || ts.isDefaultClause(p) ? p.statements : undefined;
    if (!stmts) continue;
    for (const st of stmts) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return oneLine(d.initializer.getText(sf)).slice(0, 100);
    }
  }
  return null;
}
function placeholderSources(n: ts.Node, sf: ts.SourceFile): string {
  const out: string[] = [];
  const idents = (e: ts.Node) => {
    if (ts.isIdentifier(e)) { const r = resolveIdent(e.text, n, sf); if (r) out.push(`${e.text}=${r}`); }
    else if (ts.isCallExpression(e) || ts.isPropertyAccessExpression(e) || ts.isConditionalExpression(e) || ts.isBinaryExpression(e)) ts.forEachChild(e, idents);
  };
  if (ts.isTemplateExpression(n)) for (const sp of n.templateSpans) idents(sp.expression);
  else if (ts.isIdentifier(n) || ts.isCallExpression(n)) idents(n);
  return [...new Set(out)].join("; ");
}

function componentOf(n: ts.Node, sf: ts.SourceFile): string {
  for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
    if ((ts.isFunctionDeclaration(p) || ts.isClassDeclaration(p)) && p.name) return p.name.text;
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent) && ts.isIdentifier(p.parent.name)) return p.parent.name.text;
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) && (!p.initializer || !ts.isArrowFunction(p.initializer))) {
      // module-level constant (e.g. a copy table)
      if (ts.isSourceFile(p.parent.parent?.parent ?? sf) || ts.isVariableStatement(p.parent.parent)) {
        if (!hasFunctionAncestor(p)) return p.name.text;
      }
    }
    if (ts.isMethodDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  }
  return path.basename(sf.fileName).replace(/\.[jt]sx?$/, "");
}
function hasFunctionAncestor(n: ts.Node): boolean {
  for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true;
  return false;
}

/** Conditions that gate a node: `a && <X/>`, `a ? <X/> : <Y/>`, `if (a) {..}` between the node and its component. */
function guardsOf(n: ts.Node, sf: ts.SourceFile): string[] {
  const g: string[] = [];
  for (let c: ts.Node = n, p = n.parent; p && !ts.isFunctionDeclaration(p); c = p, p = p.parent) {
    if (ts.isArrowFunction(p) && ts.isVariableDeclaration(p.parent)) break;
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && p.right === c) g.push(oneLine(p.left.getText(sf)));
    else if (ts.isConditionalExpression(p) && c !== p.condition) g.push((c === p.whenTrue ? "" : "!") + "(" + oneLine(p.condition.getText(sf)) + ")");
    else if (ts.isIfStatement(p) && c !== p.expression) g.push((c === p.thenStatement ? "" : "!") + "(" + oneLine(p.expression.getText(sf)) + ")");
    else if (ts.isCaseClause(p) && c !== p.expression) g.push("case " + oneLine(p.expression.getText(sf)));
    else if (ts.isDefaultClause(p)) g.push("switch default");
  }
  return g.reverse().map((s) => (s.length > 90 ? s.slice(0, 87) + "..." : s));
}

const STATE_RULES: Array<[RegExp, string]> = [
  [/prior|transfer|placeholder|exam|credit(?!s?\b.*\bhours)/i, "prior-credit"],
  [/\bpast\b|isPast|completed|\btaken\b|\bgrade\b|status\s*===?\s*"(taken|completed)|inProgress|current|isCurrent|registered|future|isFuture|upcoming|\bterm\b|season|semester/i, "term-state"],
  [/apas|imported|audit|compar|report|degreeWorks/i, "imported"],
  [/user|signedIn|session|auth|account|email|signedOut|supabase|cloud/i, "signed-in/out"],
  [/programs?\b|program\.|programId|major|minor/i, "programs"],
  [/reports?\b|reports\.length|files?\b/i, "reports"],
  [/error|fail|\bnotFound\b|offline|loading|saving|empty|pending/i, "ui-state"],
];
function statesOf(guard: string[], text: string, via: string): string[] {
  const hay = guard.join(" ");
  const s = new Set<string>();
  for (const [re, name] of STATE_RULES) if (re.test(hay)) s.add(name);
  // wording that names a state
  if (/\b(taken|locked|registered|in progress|planned|completed)\b/i.test(text)) s.add("term-state?");
  if (/\b(prior credit|transfer|placeholder)\b/i.test(text)) s.add("prior-credit?");
  if (/\b(sign(ed)? (in|out)|account|log ?in|cloud)\b/i.test(text)) s.add("signed-in/out?");
  if (/\b(APAS|import(ed)?|report)\b/i.test(text)) s.add("imported?");
  if (/\b(programs?|majors?|minors?)\b/i.test(text)) s.add("programs?");
  if (s.size === 0) s.add(guard.length ? "guarded: other" : "always");
  void via;
  return [...s];
}

const looksLikeProse = (t: string) => {
  if (!hasLetter(t) || t.length < 4) return false;
  if (/^[MmLlHhVvCcSsQqTtAaZz][\d\s.,-]/.test(t) && !/[a-z]{3}/.test(t.replace(/[MmLlHhVvCcSsQqTtAaZz]/g, ""))) return false; // svg path data
  if (/^[\w:@\[\]!\/.-]+(\s[\w:@\[\]!\/.&>*()'=-]+)*$/.test(t) && /[:\[!]|-\w/.test(t) && !/[A-Z][a-z]+ [a-z]+ [a-z]/.test(t)) return false; // tailwind classes
  if (/^(https?:|\/|\.|#|@|data:|[\w-]+\/[\w./-]+$)/.test(t)) return false; // urls, paths, imports
  if (/^[a-z0-9_.:\-[\]#>~* ()"=,%]+$/.test(t) && !/\s{1}[a-z]+\s[a-z]+\s/.test(t)) return false; // css-ish / identifiers
  if (/[{};]\s|:\s*[\w.#-]+;/.test(t) && /[{;]/.test(t)) return false; // css text
  if (/\(\?[:=!<]|\\[sdw]|s\+/.test(t)) return false; // regex source
  if (/^[a-z ]+$/.test(t) && t.split(" ").length >= 10) return false; // stop-word lists
  return /\s/.test(t) && /^[A-Z"“'(]|[.?!:]$|\s(the|a|an|to|of|your|you|is|are|no|not|has|have|for|in|on)\s/i.test(t);
};

function ignoredContext(n: ts.Node, sf: ts.SourceFile): boolean {
  const p = n.parent;
  if (!p) return true;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isImportTypeNode(p)) return true;
  if (ts.isCaseClause(p) && p.expression === n) return true;
  if (ts.isPropertyAssignment(p) && p.name === n) return true;
  if (ts.isElementAccessExpression(p) && p.argumentExpression === n) return true;
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return true;
  if (ts.isCallExpression(p)) {
    const callee = oneLine(p.expression.getText(sf));
    if (/^(console\.|logger\.|log\.|require$|import$|new URL|fetch$|window\.open|\w*\.?(includes|startsWith|endsWith|indexOf|has|get|set|getItem|setItem|removeItem|querySelector\w*|getElementById|getAttribute|setAttribute|addEventListener|removeEventListener|postMessage|test|match|split|replace\w*|localeCompare|sendMessage|cn|clsx|join|append|then|json)$)/.test(callee)) return true;
    if (/(^|\.)(describe|it|test|expect)$/.test(callee)) return true;
  }
  if (ts.isNewExpression(p) && /^(URL|RegExp|Set|Map|Intl\.\w+|Date|BroadcastChannel|Worker|Request|Response|Headers)$/.test(p.expression.getText(sf))) return true;
  // inside attributes that never render
  for (let q: ts.Node | undefined = p; q && !ts.isSourceFile(q); q = q.parent) {
    if (ts.isJsxAttribute(q)) {
      const name = ts.isIdentifier(q.name) ? q.name.text : q.name.name.text;
      if (NEVER_ATTRS.has(name) || /^data-/.test(name) || /^aria-(controls|labelledby|describedby|owns|haspopup|expanded|current|live|selected|checked|pressed|orientation|sort|relevant|atomic|busy|hidden|modal|level|disabled|invalid|required|autocomplete|activedescendant)$/.test(name)) return true;
      break;
    }
    if (ts.isTypeNode(q) || ts.isInterfaceDeclaration(q) || ts.isTypeAliasDeclaration(q)) return true;
    if (ts.isFunctionLike(q)) break;
  }
  return false;
}

export function scanSource(fileName: string, text: string): StringRow[] {
  const kind = /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : /\.jsx?$/.test(fileName) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const rows: StringRow[] = [];
  const seen = new Set<ts.Node>();
  const add = (node: ts.Node, str: string, via: string, extraGuard: string[] = []) => {
    if (seen.has(node)) return;
    seen.add(node);
    const t = str.replace(/\s+/g, " ").trim();
    if (!t || (via !== "jsx-dynamic" && !hasLetter(t.replace(/\$\{[^}]*\}/g, "")))) return;
    const guard = [...guardsOf(node, sf), ...extraGuard];
    rows.push({
      file: fileName,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      text: t,
      component: componentOf(node, sf),
      via,
      guard: guard.join(" && "),
      states: statesOf(guard, t, via).join(";"),
      src: placeholderSources(node, sf),
    });
  };

  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return;

    if (ts.isJsxText(n)) {
      const t = n.getText(sf).replace(/&(quot|apos|amp|ldquo|rdquo|lsquo|rsquo|nbsp|mdash|ndash|hellip);/g, (_, e: string) => ({ quot: '"', apos: "'", amp: "&", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", nbsp: " ", mdash: "—", ndash: "–", hellip: "…" })[e] ?? "");
      if (t.trim() && !/^\s*$/.test(t)) add(n, t, "jsx-text");
    } else if (ts.isJsxAttribute(n) && n.initializer) {
      const name = ts.isIdentifier(n.name) ? n.name.text : n.name.name.text;
      if (RENDER_ATTRS.has(name) && !NEVER_ATTRS.has(name)) {
        const init = n.initializer;
        const nodes = ts.isStringLiteral(init) ? [init] : ts.isJsxExpression(init) && init.expression ? valueLiterals(init.expression, sf) : [];
        for (const l of nodes) { const s = literalText(l, sf); if (s !== null) add(l, s, "attr:" + name); }
      }
    } else if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      for (const l of valueLiterals(n.expression, sf)) { const s = literalText(l, sf); if (s !== null) add(l, s, "jsx-child"); }
      // Computed text: `{label}` or `{termLabel(t)}`. The scan cannot see the string, so it records the expression
      // and where an identifier comes from, for the reader. Only label-like helpers, to keep the table readable.
      const e = n.expression;
      const helper = /^(\w*(label|title|name|format|describe|wording|message|reason|term)\w*)$/i;
      const calleeOf = (x: ts.Node) => (ts.isCallExpression(x) ? (ts.isIdentifier(x.expression) ? x.expression.text : ts.isPropertyAccessExpression(x.expression) ? x.expression.name.text : "") : "");
      if (ts.isCallExpression(e) && helper.test(calleeOf(e))) add(e, "${" + oneLine(e.getText(sf)).slice(0, 60) + "}", "jsx-dynamic");
      else if (ts.isIdentifier(e)) {
        const src = placeholderSources(e, sf);
        if (/=\s*\w*(label|title|name|describe|wording|message)\w*\(/i.test(src)) add(e, "${" + e.text + "}", "jsx-dynamic");
      }
    } else if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const callee = ts.isCallExpression(n) ? n.expression : n.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
      const isErr = ts.isNewExpression(n) && /^(\w*Error)$/.test(name);
      if (CALLS.test(name) || isErr) {
        for (const a of n.arguments ?? []) for (const l of valueLiterals(a, sf)) { const s = literalText(l, sf); if (s !== null) add(l, s, (isErr ? "error:" : "call:") + name); }
      }
    } else if (ts.isPropertyAssignment(n)) {
      const key = ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : "";
      if (UI_KEYS.has(key) && !hasFunctionLikeJsxAttr(n)) {
        for (const l of valueLiterals(n.initializer, sf)) { const s = literalText(l, sf); if (s !== null && hasLetter(s)) add(l, s, "key:" + key); }
      }
    } else if (ts.isReturnStatement(n) && n.expression && !hasJsxAncestorReturn(n)) {
      // functions that return display text (term labels, status words)
      for (const l of valueLiterals(n.expression, sf)) { const s = literalText(l, sf); if (s !== null && /^[A-Z]/.test(s) && hasLetter(s) && !ignoredContext(l, sf)) add(l, s, "return"); }
    }

    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) && !seen.has(n) && !ignoredContext(n, sf)) {
      const s = literalText(n, sf)!;
      const flat = s.replace(/\$\{[^}]*\}/g, "x");
      if (looksLikeProse(flat)) add(n, s, "prose");
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return rows;
}
const hasFunctionLikeJsxAttr = (n: ts.Node) => { for (let p = n.parent; p; p = p.parent) if (ts.isJsxAttribute(p) && ts.isIdentifier(p.name) && p.name.text === "className") return true; return false; };
const hasJsxAncestorReturn = (n: ts.Node) => n.parent && ts.isJsxElement(n.parent);

export function listFiles(root: string): string[] {
  const out: string[] = [];
  // src/domain is outside the plan's three roots but holds the wording modules the UI renders (lockWording, term labels, health messages).
  const dirs = ["src/features", "src/app", "extension/src", "src/domain"];
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = path.join(d, e);
      if (statSync(p).isDirectory()) { if (e !== "__fixtures__" && e !== "node_modules") walk(p); continue; }
      if (/\.(tsx?|jsx?|mjs)$/.test(e) && !/\.(test|spec)\.[jt]sx?$/.test(e) && !e.endsWith(".d.ts")) out.push(p);
    }
  };
  for (const d of dirs) if (existsSync(path.join(root, d))) walk(path.join(root, d));
  return out.map((p) => path.relative(root, p)).sort();
}

/** popup.html holds the extension popup's text; scan its text nodes crudely. */
export function scanHtml(fileName: string, text: string): StringRow[] {
  const rows: StringRow[] = [];
  const lines = text.split("\n");
  let inStyle = false, inScript = false;
  lines.forEach((ln, i) => {
    if (/<style/.test(ln)) inStyle = true;
    if (/<script/.test(ln)) inScript = true;
    if (!inStyle && !inScript) {
      for (const m of ln.matchAll(/>([^<>]*[A-Za-z][^<>]*)</g)) rows.push({ file: fileName, line: i + 1, text: oneLine(m[1]), component: "popup.html", via: "html-text", guard: "", states: "always", src: "" });
      for (const m of ln.matchAll(/\b(aria-label|title|placeholder|alt)="([^"]+)"/g)) rows.push({ file: fileName, line: i + 1, text: m[2], component: "popup.html", via: "attr:" + m[1], guard: "", states: "always", src: "" });
    }
    if (/<\/style/.test(ln)) inStyle = false;
    if (/<\/script/.test(ln)) inScript = false;
  });
  return rows;
}

export function scanRepo(root: string): { rows: StringRow[]; files: string[] } {
  const files = listFiles(root);
  const rows: StringRow[] = [];
  for (const f of files) rows.push(...scanSource(f, readFileSync(path.join(root, f), "utf8")));
  for (const f of ["extension/src/popup.html"]) if (existsSync(path.join(root, f))) { files.push(f); rows.push(...scanHtml(f, readFileSync(path.join(root, f), "utf8"))); }
  rows.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { rows, files };
}

const csvCell = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
export function toCsv(rows: StringRow[]): string {
  return ["file,line,text,component,via,guard,states,src", ...rows.map((r) => [r.file, r.line, r.text, r.component, r.via, r.guard, r.states, r.src].map(csvCell).join(","))].join("\n") + "\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = process.cwd();
  const outDir = process.argv[2] ?? path.join(root, "e2e/ui-audit/out");
  mkdirSync(outDir, { recursive: true });
  const { rows, files } = scanRepo(root);
  writeFileSync(path.join(outDir, "strings.csv"), toCsv(rows));
  writeFileSync(path.join(outDir, "strings.json"), JSON.stringify(rows, null, 1));
  console.log(`${rows.length} strings in ${new Set(rows.map((r) => r.file)).size} of ${files.length} files -> ${outDir}`);
}
