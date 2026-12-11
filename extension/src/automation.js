/**
 * Pure helpers for running an APAS audit automatically (B1, Hadi's decision 2026-10-27). Written by
 * Hadi's Claude from real uAchieve 5.2 pages (Run APAS, Completed APAS list, audit results).
 * No DOM or extension APIs here, so src/features/apas/automation.test.ts can run them in a VM.
 */
// A global on purpose, like protocol.js: content scripts share it by load order.
var PLANUMN_AUTO = {
  CREATE_PATH: "/selfservice/audit/create.html",
  LIST_PATH: "/selfservice/audit/list.html",
  /** Give up waiting for the new audit after this long (the list page refreshes itself every few seconds). */
  WAIT_MS: 4 * 60 * 1000,
  /** The wait step reloads the list after 3 x this (15 s) if the page hasn't refreshed itself; apas.js quotes that number to the student. */
  RELOAD_MS: 5000,
  /** All-audits import (Hadi's Claude): the most audits one import sends (the same cap as MAX_BATCH in protocol.js). */
  MAX_BATCH: 8,
  /** The set of new audits must be unchanged across this many consecutive list loads (15 s apart) after the first one appears. */
  SETTLE_LOADS: 2,
  /** #201 (Hadi's Claude): how long to wait for the element a step expects (a page may render late) before judging the page wrong. */
  EXPECT_MS: 10000,
  /** #201: how many times a step may navigate again after the page wasn't what it expected, before falling back to the manual Send. */
  MAX_TRIES: 2,
  /** #201: the pause before such a retry, so the tab can never reload faster than this. */
  NAV_GAP_MS: 4000,

  /** Which APAS page this is: "create", "list", "audit" or "other". */
  pageKind(pathname, hasAudit) {
    if (hasAudit) return "audit";
    if (pathname.endsWith("/audit/create.html")) return "create";
    if (pathname.endsWith("/audit/list.html")) return "list";
    return "other";
  },

  /** The audit id from a "read.html?id=…" link, or null. */
  auditId(href) {
    const m = /[?&]id=([^&#]+)/.exec(href || "");
    return m ? decodeURIComponent(m[1]) : null;
  },

  /**
   * A degree program (not honors, lower-division or a course check): APAS code "1 PPPP SS DDD" with a
   * real degree part. Same rule as apasProgramId in src/domain/apasPlan.ts.
   */
  isDegreeProgram(code) {
    const c = String(code || "").trim();
    return /^1\d{9}$/.test(c) && c.slice(7) !== "000";
  },

  /**
   * All-audits import (Hadi's Claude): every audit this run created, in the order to send them: rows not in
   * `baseline` (they appeared after we ran the audit), degree programs first, then the rest, each group in list
   * order (newest first). At most MAX_BATCH. Empty while none is new. rows: [{ id, program, code? }] in page
   * order; `code` is the APAS program code if the row shows one apart from its link text.
   */
  pickNewAudits(rows, baseline) {
    const seen = new Set(baseline || []);
    const added = new Set();
    const fresh = rows.filter((r) => {
      if (!r.id || seen.has(r.id) || added.has(r.id)) return false;
      added.add(r.id);
      return true;
    });
    const degree = (r) => PLANUMN_AUTO.isDegreeProgram(r.program) || PLANUMN_AUTO.isDegreeProgram(r.code);
    return fresh.filter(degree).concat(fresh.filter((r) => !degree(r))).slice(0, PLANUMN_AUTO.MAX_BATCH);
  },

  /**
   * The completeness rule (heuristics.md section 8): the new audits are all there once the set of new ids has been
   * the same on SETTLE_LOADS list loads in a row after it first appeared. APAS's create page gives no count of
   * declared programs we can rely on, and audits finish at different times.
   * prev: { ids, stable } or null (nothing seen yet); ids: the new ids now; isLoad: this look is a fresh page load
   * (only loads count towards "stable"; the 2 s polls on the same page can only reset it).
   */
  settle(prev, ids, isLoad) {
    const same = prev && prev.ids.length === ids.length && ids.every((id) => prev.ids.includes(id));
    const stable = same ? prev.stable + (isLoad ? 1 : 0) : 0;
    return { ids, stable, done: ids.length > 0 && stable >= PLANUMN_AUTO.SETTLE_LOADS };
  },

  /**
   * Declared programs APAS is about to run (Hadi's Claude): how many audits Run Declared Programs creates, read from the
   * create page's table (columns Degree Program | Title | Catalog Year | Program Status). tables: [{ headers: string[],
   * rows: string[] (the first cell's text of each body row), inSection?: boolean (the table sits in the Run Declared
   * Programs section) }]. Counts the rows whose first cell holds a 10-digit program code, duplicates included (a program
   * listed twice runs twice). Returns the count, or null when there is no such table or no such row.
   */
  declaredCount(tables) {
    for (const t of tables || []) {
      const header = (t.headers || []).some((h) => /degree\s*program/i.test(String(h)));
      if (!header && !t.inSection) continue;
      const n = (t.rows || []).filter((c) => /^\s*\d{10}\s*$/.test(String(c))).length;
      if (n > 0) return n;
    }
    return null;
  },

  /**
   * The completeness rule with a known count (heuristics.md section 8): when `expected` is a positive number, the new
   * audits are all there once there are at least min(expected, MAX_BATCH) of them, at once and without waiting for the
   * set to settle. When expected is not a positive number, this is `settle`. Same shape as settle's result.
   */
  complete(prev, ids, isLoad, expected) {
    const s = PLANUMN_AUTO.settle(prev, ids, isLoad);
    if (typeof expected !== "number" || !(expected > 0)) return s;
    const want = Math.min(Math.floor(expected), PLANUMN_AUTO.MAX_BATCH);
    return { ids: s.ids, stable: s.stable, done: ids.length >= want };
  },
};
