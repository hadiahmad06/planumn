/**
 * L21 APAS injection, the part with no browser APIs (Hadi's Claude, 2026-12-07; Hadi approved injection on
 * 2026-10-27, docs/human/roadmap.md "APAS automation and injection"). Loaded by the background (to check the
 * plan the student sends) and by the APAS content script `inject.js` (to draw it). src/features/apas/inject.test.ts
 * runs this file against synthetic APAS HTML.
 *
 * Read-only on APAS: it only adds labelled elements (`data-planumn-injected`) and removes them again. It never
 * edits what APAS wrote, never submits a form, never makes a network request. Matching rules (APAS line to
 * course) are listed in docs/agent/heuristics.md, section "APAS injection".
 */
// A global on purpose, like protocol.js: content scripts and Firefox background scripts share it by load order.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
var PLANUMN_INJECT = (() => {
  const MARK = "data-planumn-injected";
  const KEYS = {
    // chrome.storage.local: the opt-in switch (off until the student turns it on) and a counter that changes
    // whenever the switch or the plan does, so open APAS tabs redraw.
    ENABLED: "injectEnabled",
    REVISION: "injectRevision",
    // chrome.storage.session: the plan the student sent. Gone when the browser closes.
    PLAN: "injectPlan",
  };

  const CODE = /^[A-Z&]{1,8} \d{4}[A-Z]?$/;
  const LABEL = /^(Spring|Summer|Fall) \d{4}$/;
  const TERM = /^1\d{2}[359]$/;

  /** "1279" -> "Fall 2027" (same format as src/domain/terms.ts). */
  const termName = (t) => `${{ 3: "Spring", 5: "Summer", 9: "Fall" }[t[3]]} ${2000 + Number(t.slice(1, 3))}`;

  /**
   * Check a plan sent from planu.mn and keep only the fields drawn: course code, term code and term label.
   * Returns null when nothing usable is left. Everything is re-checked here because the message crossed a page.
   */
  function sanitizePlan(raw, maxCourses) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.courses)) return null;
    const seen = new Set();
    const courses = [];
    // Bound the work on an oversized array: look at no more than twice the cap of raw entries.
    for (const c of raw.courses.slice(0, maxCourses * 2)) {
      if (courses.length >= maxCourses) break;
      if (!c || typeof c.code !== "string" || typeof c.term !== "string" || typeof c.label !== "string") continue;
      if (!CODE.test(c.code) || !TERM.test(c.term) || !LABEL.test(c.label)) continue;
      if (termName(c.term) !== c.label) continue; // the label must say what the term code says
      const key = `${c.code}|${c.term}`;
      if (seen.has(key)) continue;
      seen.add(key);
      courses.push({ code: c.code, term: c.term, label: c.label });
    }
    if (courses.length === 0) return null;
    return { courses, sentAt: typeof raw.sentAt === "string" ? raw.sentAt.slice(0, 40) : "" };
  }

  /** "1CSCI", "1EE  " -> "CSCI", "EE" (the leading digit is the UMN campus). "*****" stays a wildcard. */
  function normDept(raw) {
    const d = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, " ");
    return /^\d[A-Z&*]/.test(d) ? d.slice(1) : d;
  }

  /** "4161 " -> "4161". */
  const normNumber = (raw) => String(raw ?? "").trim().toUpperCase();

  /** Honors / Writing Intensive / Variable-title versions count as the base course: "1933H" -> "1933". */
  const baseNumber = (n) => (/^\d{4}[HVW]$/.test(n) ? n.slice(0, -1) : n);

  /** A listed APAS course as {dept, number, wildcard}, or null if it has no usable department and number. */
  function listed(dept, number) {
    const d = normDept(dept);
    const n = normNumber(number);
    if (!d || !n) return null;
    return { dept: d, number: n, wildcard: /^\*+$/.test(d) || n.includes("*") };
  }

  /** Does a planned course ("CSCI 4011") fit an APAS list entry? Wildcards: "CSCI 4***", "EE *****". */
  function matches(entry, code) {
    const i = code.lastIndexOf(" ");
    const dept = code.slice(0, i);
    const number = code.slice(i + 1);
    if (!/^\*+$/.test(entry.dept) && entry.dept !== dept) return false;
    if (!entry.number.includes("*")) return baseNumber(entry.number) === baseNumber(number);
    const prefix = entry.number.slice(0, entry.number.indexOf("*"));
    return number.startsWith(prefix);
  }

  const entryKey = (e) => `${e.dept} ${e.number}`;
  const sortTerm = (a, b) => Number(a.term) - Number(b.term) || (a.code < b.code ? -1 : 1);
  const describe = (c) => `${c.code} (${c.label})`;

  function make(doc, tag, text, title, style) {
    const el = doc.createElement(tag);
    el.setAttribute(MARK, "1");
    el.textContent = text;
    el.title = title;
    el.style.cssText = style;
    return el;
  }

  const WHY = "Added by the planu.mn extension from the plan you sent. It is not part of your APAS audit and APAS does not use it.";
  const BADGE_STYLE =
    "display:inline-block;margin:0 4px;padding:0 6px;border:1px solid #7a0019;border-radius:10px;color:#7a0019;background:#fff;font:italic 12px/1.5 system-ui,sans-serif;white-space:nowrap";
  const NOTE_STYLE =
    "display:block;margin:6px 0 0;padding:4px 8px;border-left:3px solid #7a0019;background:#faf3f4;color:#1a1a1a;font:13px/1.4 system-ui,sans-serif";

  /** Remove everything this script added. Returns how many elements went. */
  function undecorate(doc) {
    const added = doc.querySelectorAll(`[${MARK}]`);
    added.forEach((el) => el.remove());
    return added.length;
  }

  /**
   * Label "Select from" courses and open sub-requirements with what the plan schedules. Returns the number of
   * labelled course entries. Re-running first removes the earlier labels, so it never stacks.
   */
  function decorate(doc, plan) {
    undecorate(doc);
    if (!plan || !plan.courses.length) return 0;
    const forEntry = (entry) => plan.courses.filter((c) => matches(entry, c.code)).sort(sortTerm);
    let labelled = 0;

    for (const sub of doc.querySelectorAll(".subrequirement")) {
      // Only this sub-requirement's own elements: a nested one is visited on its own turn.
      const own = (el) => el.closest(".subrequirement") === sub;
      const open = ![...sub.querySelectorAll(".subreqPretext .Status_OK")].some(own);
      const hits = new Map();
      const done = new Set(); // one label per listed course per list (APAS prints some twice)
      for (const span of sub.querySelectorAll(".selectfromcourses .course")) {
        if (!own(span)) continue;
        const entry = listed(span.getAttribute("department"), span.getAttribute("number"));
        if (!entry) continue;
        const key = entryKey(entry);
        const found = forEntry(entry);
        if (found.length === 0 || done.has(key)) continue;
        done.add(key);
        for (const c of found) hits.set(`${c.code}|${c.term}`, c);
        const text = entry.wildcard
          ? `from planu.mn: ${found.slice(0, 3).map(describe).join(", ")}${found.length > 3 ? `, +${found.length - 3} more` : ""}`
          : `from planu.mn: ${found.map((c) => (c.code === `${entry.dept} ${entry.number}` ? c.label : `${c.code}, ${c.label}`)).join("; ")}`;
        span.after(make(doc, "span", text, entry.wildcard ? `${WHY} Matched by the pattern ${key}.` : WHY, BADGE_STYLE));
        labelled++;
      }
      if (open && hits.size > 0) {
        const body = sub.querySelector(".subreqBody") ?? sub;
        const list = [...hits.values()].sort(sortTerm).map(describe).join(", ");
        body.append(
          make(doc, "div", `from planu.mn: your plan schedules ${list} from this list. APAS decides whether it counts.`, WHY, NOTE_STYLE),
        );
      }
    }
    return labelled;
  }

  return { MARK, KEYS, sanitizePlan, normDept, listed, matches, decorate, undecorate };
})();
