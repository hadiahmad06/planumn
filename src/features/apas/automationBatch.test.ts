import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { APAS_PROTOCOL as P } from "./protocol";

/**
 * All-audits import (Hadi's Claude): runs the real extension/src/apas.js and background.js together in VMs. A virtual clock and a fake
 * APAS site (a list whose audits appear at chosen times, audit pages, the request page) stand in for umn.uachieve.com; the planu.mn
 * bridge is a stub that acknowledges (or not) every report. Navigating "loads" apas.js again with the saved state, like the browser.
 */
const src = (f: string) => readFileSync(path.resolve(__dirname, "../../../extension/src", f), "utf8");
const APAS = "https://umn.uachieve.com";
const SITE = "http://localhost:3420";
const NONCE = "c".repeat(32);

type Msg = Record<string, unknown>;
interface FakeEl {
  textContent: string;
  className: string;
  children: FakeEl[];
  listeners: Record<string, () => unknown>;
  [k: string]: unknown;
}
interface SiteAudit {
  id: string;
  program: string;
  /** Virtual ms after the Run Declared Programs click at which the audit shows on the list (negative: it was there before). */
  at: number;
}

function world(opts: { audits: SiteAudit[]; /** First-cell codes of the create page's Run Declared Programs table (none: the page has no such table). */ declared?: string[]; replyToReport?: (n: number) => unknown; override?: (m: Msg) => unknown }) {
  let clock = 0;
  const navs: { url: string; at: number }[] = [];
  const reloads: number[] = [];
  const session = new Map<string, string>();
  const sessionStorage = {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, v),
    removeItem: (k: string) => void session.delete(k),
  };
  const titles: string[] = [];
  const announced: string[] = [];
  const site = { ranAt: null as number | null };
  let loads = 0;
  let current = "";
  let bigPages = false;
  let navsAtLoad = 0;
  let reloadsAtLoad = 0;

  // ---- background.js, with the planu.mn side stubbed out ----
  const store: Record<string, unknown> = {};
  const toPlanumn: Msg[] = []; // everything the background sent to the planu.mn tab (reports and statuses)
  const activated: number[] = [];
  let reports = 0;
  let onMessage!: (m: Msg, s: unknown, respond: (r: unknown) => void) => unknown;
  const bgCtx = {
    URL,
    Promise,
    Date,
    setTimeout: () => 0, // the ack race timer never fires here
    chrome: {
      runtime: { onMessage: { addListener: (l: typeof onMessage) => (onMessage = l) } },
      storage: {
        session: {
          get: async (k: string) => (k in store ? { [k]: store[k] } : {}),
          set: async (o: Record<string, unknown>) => void Object.assign(store, o),
          remove: async (k: string) => void delete store[k],
        },
        local: { get: async () => ({}), set: async () => {} },
      },
      tabs: {
        create: async () => ({ id: 100 }),
        get: async (id: number) => ({ id, url: id === 1 ? `${SITE}/plan/apas` : `${APAS}/` }),
        update: async (id: number) => void activated.push(id),
        remove: async () => {},
        sendMessage: async (_tab: number, m: Msg) => {
          toPlanumn.push(m);
          if (m.type !== P.REPORT) return { ok: true };
          reports++;
          return opts.replyToReport ? opts.replyToReport(reports) : { ok: true };
        },
        onRemoved: { addListener: () => {} },
      },
    },
  };
  runInNewContext(
    `${src("protocol.js")}\n${src("inject-core.js")}\n${src("background.js").replace("__PLANUMN_ORIGINS__", JSON.stringify([SITE]))}`,
    bgCtx,
  );
  const bg = (message: Msg, sender: { tab: { id: number }; url: string }) =>
    new Promise<Record<string, unknown>>((resolve) => onMessage(message, sender, resolve as (r: unknown) => void));
  const apasSender = () => ({ tab: { id: 100 }, url: `${APAS}${current || "/selfservice/audit/list.html"}` });
  const pending = () => store.pendingImport as { delivered?: number; total?: number; auto?: Record<string, unknown> | null } | undefined;

  const CODE = `${src("protocol.js")}\n${src("safe-send.js")}\n${src("automation.js")}\n${src("apas.js")}`;
  const flush = async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
  };

  function load(url: string) {
    const u = new URL(url, APAS);
    current = u.pathname + u.search;
    loads++;
    navsAtLoad = navs.length;
    reloadsAtLoad = reloads.length;
    const loadedAt = clock;
    const timers = new Map<number, { fn: () => unknown; at: number; every?: number }>();
    let nextId = 1;
    const parts: Record<string, FakeEl> = {};
    const mkEl = (): FakeEl => {
      const e: FakeEl = {
        textContent: "",
        className: "",
        children: [],
        listeners: {},
        dataset: {},
        classList: { toggle() {}, contains: () => false },
        addEventListener(type: string, fn: () => unknown) {
          e.listeners[type] = fn;
        },
        replaceChildren(...kids: FakeEl[]) {
          e.children = kids;
        },
        append() {},
        setAttribute() {},
        contains: () => false,
        querySelector: () => null,
        focus() {},
        remove() {},
      };
      return e;
    };
    const part = (sel: string) => {
      if (parts[sel]) return parts[sel];
      const e = mkEl();
      if (sel === ".title" || sel === ".sr") {
        let text = "";
        Object.defineProperty(e, "textContent", {
          get: () => text,
          set: (v: string) => {
            text = v;
            (sel === ".title" ? titles : announced).push(v);
          },
        });
      }
      return (parts[sel] = e);
    };
    const host = mkEl();
    host.getHTML = () => (bigPages ? "x".repeat(5 * 1024 * 1024 + 1) : `<html>${u.search}</html>`);
    host.attachShadow = () => ({ append() {}, querySelector: part, activeElement: null });
    const isAudit = u.pathname.endsWith("/audit/read.html");
    const rowsNow = () => opts.audits
      .filter((a) => a.at < 0 || (site.ranAt !== null && clock >= site.ranAt + a.at))
      .sort((a, b) => b.at - a.at)
      .map((a) => ({
        textContent: `${a.program}`,
        querySelector: () => ({
          getAttribute: () => `read.html?id=${a.id}`,
          textContent: a.program,
          href: `${APAS}/selfservice/audit/read.html?id=${a.id}`,
        }),
      }));
    const ctx = {
      URL,
      chrome: { runtime: { sendMessage: async (m: Msg) => (opts.override?.(m) ?? bg(m, apasSender())) } },
      Date: { now: () => clock },
      document: {
        title: "Audit",
        createElement: (tag: string) => (tag === "div" ? host : mkEl()),
        createElementNS: () => mkEl(),
        documentElement: { appendChild() {}, cloneNode: () => ({}) },
        querySelector: (sel: string) => {
          if (sel === "#audit") return isAudit ? {} : null;
          if (sel === "#runAudit" && u.pathname.endsWith("/audit/create.html")) return { click: () => void (site.ranAt = clock) };
          return null;
        },
        querySelectorAll: (sel: string) => {
          if (sel === "table" && u.pathname.endsWith("/audit/create.html") && opts.declared) {
            const cell = (t: string) => ({ textContent: t });
            const head = { querySelector: (q: string) => (q === "th" ? cell("Degree Program") : null), querySelectorAll: () => ["Degree Program", "Title", "Catalog Year", "Program Status"].map(cell) };
            const trs = opts.declared.map((code) => ({ querySelector: (q: string) => (q === "th" ? null : cell(code)), querySelectorAll: () => [cell(code)] }));
            return [{ querySelectorAll: () => [head, ...trs] }];
          }
          return u.pathname.endsWith("/audit/list.html") && sel === "#JobQueueRun tbody tr" ? rowsNow() : [];
        },
      },
      window: {
        sessionStorage,
        location: {
          pathname: u.pathname,
          origin: APAS,
          assign: (to: string) => navs.push({ url: to, at: clock }),
          reload: () => reloads.push(clock),
        },
      },
      setTimeout: (fn: () => unknown, ms: number) => (timers.set(nextId, { fn, at: clock + ms }), nextId++),
      setInterval: (fn: () => unknown, ms: number) => (timers.set(nextId, { fn, at: clock + ms, every: ms }), nextId++),
      clearTimeout: (id: number) => void timers.delete(id),
      clearInterval: (id: number) => void timers.delete(id),
    };
    void loadedAt;
    runInNewContext(CODE, ctx);
    async function advance(ms: number) {
      const end = clock + ms;
      const before = navs.length;
      for (;;) {
        let next: [number, { fn: () => unknown; at: number; every?: number }] | null = null;
        for (const t of timers) if (t[1].at <= end && (!next || t[1].at < next[1].at)) next = t;
        if (!next) break;
        const [id, t] = next;
        clock = Math.max(clock, t.at);
        if (t.every) t.at += t.every;
        else timers.delete(id);
        await t.fn();
        await flush();
        if (navs.length > before || reloads.length > 0 && reloads.at(-1) === clock) return;
      }
      clock = end;
    }
    return {
      flush,
      advance,
      title: () => part(".title").textContent,
      detail: () => part(".detail").textContent,
      labels: () => part(".actions").children.map((b) => b.textContent),
      press: async (label: string) => {
        await part(".actions").children.find((b) => b.textContent === label)!.listeners.click();
        await flush();
      },
    };
  }

  type Page = ReturnType<typeof load>;
  const w = {
    navs,
    reloads,
    titles,
    announced,
    toPlanumn,
    activated,
    pending,
    site,
    now: () => clock,
    bg,
    /** From now on every audit page is over the size limit. */
    bigPages: () => void (bigPages = true),
    get loads() {
      return loads;
    },
    /** planu.mn started the import: the background holds the pending import for the APAS tab. */
    async start() {
      await bg({ kind: "start", nonce: NONCE }, { tab: { id: 1 }, url: `${SITE}/plan/apas` });
    },
    async open(url: string) {
      const p = load(url);
      await p.flush();
      return p;
    },
    /**
     * Follow the tab like a browser: run the page's timers; when it navigates (or reloads), load what it asked for. Ends when a page
     * stays put for `settleMs`, or after `totalMs` of virtual time, or `maxLoads` loads.
     */
    /** Run the page's timers up to `ms`; if it navigated or reloaded (also while loading), load what it asked for. null: it stayed put. */
    async step(p: Page, ms = 60_000) {
      if (navs.length === navsAtLoad && reloads.length === reloadsAtLoad) await p.advance(ms);
      if (navs.length > navsAtLoad) return w.open(navs.at(-1)!.url);
      if (reloads.length > reloadsAtLoad) return w.open(`${APAS}${current}`);
      return null;
    },
    /** Follow the tab like a browser until a page stays put for `settleMs` (or `totalMs` / `maxLoads` run out). */
    async follow(first: Page, { settleMs = 60_000, totalMs = 20 * 60_000, maxLoads = 80 } = {}) {
      const t0 = clock;
      let p = first;
      for (let i = 0; i < maxLoads && clock - t0 < totalMs; i++) {
        const next = await w.step(p, settleMs);
        if (!next) return p;
        p = next;
      }
      return p;
    },
    /** The "Run my audit automatically" button on a fresh list page. */
    async runAutomatically() {
      const p = await w.open(`${APAS}/selfservice/audit/list.html`);
      await p.press("Run my audit automatically");
      return p;
    },
    clockAdd: (ms: number) => void (clock += ms),
  };
  return w;
}

const ids = (w: ReturnType<typeof world>) => w.toPlanumn.filter((m) => m.type === P.REPORT).map((m) => (m.report as { html: string }).html.match(/id=([A-Za-z0-9]+)/)?.[1]);
const batches = (w: ReturnType<typeof world>) => w.toPlanumn.filter((m) => m.type === P.REPORT).map((m) => m.batch);

// A run that creates three audits at staggered times (after Run Declared Programs is clicked): a degree, a second major, honors.
// The list shows newest first, like APAS: honors, ee, cs.
function threeAudits(): SiteAudit[] {
  return [
    { id: "OLD1", program: "1027100001", at: -1 },
    { id: "CS", program: "1019600271", at: 12_000 },
    { id: "EE", program: "1026400217", at: 30_000 },
    { id: "HON", program: "1230100000", at: 50_000 },
  ];
}
const LIST = `${APAS}/selfservice/audit/list.html`;

describe("all-audits import: the whole run, in real apas.js + background.js", () => {
  it("delivers all three in order (degrees first), keeps the import pending between deliveries and clears it after the last", async () => {
    const w = world({ audits: threeAudits() });
    await w.start();
    // site audits only exist after the run click: shift their times by it
    let p = await w.runAutomatically();
    const seenPending: (number | undefined)[] = [];
    for (let i = 0; i < 80; i++) {
      const next = await w.step(p);
      seenPending.push(w.pending()?.delivered);
      if (!next) break;
      p = next;
    }
    expect(batches(w)).toEqual([
      { index: 1, total: 3 },
      { index: 2, total: 3 },
      { index: 3, total: 3 },
    ]);
    expect(ids(w)).toEqual(["EE", "CS", "HON"]); // the two degree programs in list order, then honors
    // pending: alive with delivered 1 and 2 in between, gone at the end
    expect(seenPending).toContain(1);
    expect(seenPending).toContain(2);
    expect(w.pending()).toBeUndefined();
    // the planu.mn tab is only brought forward after the last report
    expect(w.activated).toEqual([1]);
    // the bar says each report once as it goes, and ends on the total
    expect(w.titles).toContain("Sending 1 of 3: 1026400217");
    expect(w.titles).toContain("Sending 2 of 3: 1019600271");
    expect(w.titles).toContain("Sending 3 of 3: 1230100000");
    expect(p.title()).toBe("Sent 3 reports to planu.mn");
    expect(p.labels()).toEqual([]);
    // every report carried the one nonce of the import
    expect(new Set(w.toPlanumn.filter((m) => m.type === P.REPORT).map((m) => m.nonce))).toEqual(new Set([NONCE]));
  });

  it("waits for the set to settle: an audit that appears later in the wait is still included, and nothing is sent before then", async () => {
    const w = world({ audits: threeAudits() });
    await w.start();
    const p = await w.runAutomatically();
    // up to the moment the last audit (50 s) is on the list plus two unchanged loads, no audit page has been opened
    let cur = p;
    while (w.now() < 60_000) cur = (await w.step(cur, 1000)) ?? cur;
    expect(w.navs.every((n) => !n.url.includes("read.html"))).toBe(true);
    expect(w.toPlanumn).toEqual([]);
  });

  it("announces each 'Sending n of N' once, and never the elapsed timer", async () => {
    const w = world({ audits: threeAudits() });
    await w.start();
    await w.follow(await w.runAutomatically());
    const sending = w.announced.filter((a) => /^Sending \d of 3/.test(a));
    expect(sending).toHaveLength(3);
    expect(w.announced.some((a) => /Elapsed/.test(a))).toBe(false);
  });
});

describe("all-audits import: Stop, failures, timeout", () => {
  it("Stop mid-batch ends the run: the report already delivered stays, nothing more is sent or opened", async () => {
    const w = world({ audits: threeAudits() });
    await w.start();
    let p = await w.runAutomatically();
    for (let i = 0; i < 60 && ids(w).length < 1; i++) p = (await w.step(p)) ?? p;
    // the first report is delivered and the tab goes back to the list: let that page load and show its first state
    p = (await w.step(p, 1)) ?? p;
    expect(ids(w)).toEqual(["EE"]);
    // now on the list for the next one
    expect(p.title()).toMatch(/^Sending 2 of 3/);
    await p.press("Stop");
    const navsAtStop = w.navs.length;
    await p.advance(120_000);
    expect(w.navs.length).toBe(navsAtStop);
    expect(ids(w)).toEqual(["EE"]);
    expect(w.pending()).toBeUndefined();
    expect(p.title()).toBe("Stopped");
    expect(p.detail()).toMatch(/1 of 3 reports already reached planu\.mn/);
    // the import is over: the background dropped it and planu.mn was told, so the site doesn't keep waiting
    expect(p.labels()).toEqual(["Not now"]);
    expect(w.pending()).toBeUndefined();
    expect(w.toPlanumn.at(-1)).toMatchObject({ type: P.STATUS, nonce: NONCE, status: "stopped" });
  });

  it("a page too large to send ends the batch: the background drops the import and planu.mn is told", async () => {
    const w = world({ audits: threeAudits() });
    await w.start();
    let p = await w.runAutomatically();
    for (let i = 0; i < 60 && ids(w).length < 1; i++) p = (await w.step(p)) ?? p;
    expect(ids(w)).toEqual(["EE"]);
    w.bigPages(); // the next audit's page is over the limit
    const last = await w.follow(p);
    expect(ids(w)).toEqual(["EE"]);
    expect(w.pending()).toBeUndefined();
    expect(last.labels()).toEqual(["Not now"]);
    expect(w.toPlanumn.at(-1)).toMatchObject({ type: P.STATUS, nonce: NONCE, status: "stopped" });
  });

  it("endImport from any tab but the import's APAS tab changes nothing", async () => {
    const w = world({ audits: threeAudits() });
    await w.start();
    expect(await w.bg({ kind: "endImport" }, { tab: { id: 77 }, url: `${APAS}/x` })).toMatchObject({ ok: false });
    expect(await w.bg({ kind: "endImport" }, { tab: { id: 1 }, url: `${SITE}/plan/apas` })).toMatchObject({ ok: false });
    expect(w.pending()).toBeDefined();
  });

  it("a delivery that fails mid-batch stops the batch, says how many were sent, and tells the page", async () => {
    const w = world({ audits: threeAudits(), replyToReport: (n) => (n === 2 ? { ok: false, error: "no-ack" } : { ok: true }) });
    await w.start();
    const last = await w.follow(await w.runAutomatically());
    expect(ids(w)).toEqual(["EE", "CS"]); // the third was never attempted
    expect(w.pending()).toBeUndefined();
    expect(last.title()).toBe("The planu.mn import page was closed or changed");
    expect(last.detail()).toMatch(/1 of 3 reports already reached planu\.mn/);
    expect(last.detail()).toMatch(/The rest weren't sent/);
    expect(last.labels()).toEqual(["Not now"]);
    expect(w.toPlanumn.at(-1)).toMatchObject({ type: P.STATUS, nonce: NONCE, status: "stopped" });
    expect(w.activated).toEqual([]);
  });

  it("a generic failure says which report failed", async () => {
    let n = 0;
    const w = world({
      audits: threeAudits(),
      override: (m) => (m.kind === "report" && ++n === 3 ? { ok: false, error: "failed" } : undefined),
    });
    await w.start();
    const last = await w.follow(await w.runAutomatically());
    expect(n).toBe(3);
    expect(last.title()).toBe("Couldn't send report 3 of 3");
    expect(last.detail()).toMatch(/2 of 3 reports already reached planu\.mn/);
    expect(w.pending()?.auto ?? null).toBeNull();
  });

  it("at the timeout, the audits that exist are sent", async () => {
    const w = world({
      audits: [
        { id: "OLD1", program: "1027100001", at: -1 },
        { id: "CS", program: "1019600271", at: 1000 },
        { id: "EE", program: "1026400217", at: 4000 },
        { id: "HON", program: "1230100000", at: 12_000 }, // appears after the deadline
      ],
    });
    w.site.ranAt = 0;
    await w.start();
    // the run started 3 min 54 s ago (virtual): the 4-minute wait ends 6 s into this page
    await w.bg({ kind: "autoState", auto: { phase: "wait", baseline: ["OLD1"], startedAt: -234_000 } }, { tab: { id: 100 }, url: `${APAS}/selfservice/audit/list.html` });
    const last = await w.follow(await w.open(LIST));
    expect(ids(w)).toEqual(["EE", "CS"]);
    expect(batches(w)).toEqual([
      { index: 1, total: 2 },
      { index: 2, total: 2 },
    ]);
    expect(last.title()).toBe("Sent 2 reports to planu.mn");
  });

  it("one audit is still a plain single report (no batch field), as before", async () => {
    const w = world({
      audits: [
        { id: "OLD1", program: "1027100001", at: -1 },
        { id: "CS", program: "1019600271", at: 2000 },
      ],
    });
    await w.start();
    const last = await w.follow(await w.runAutomatically());
    expect(ids(w)).toEqual(["CS"]);
    expect(batches(w)).toEqual([undefined]);
    expect(last.title()).toBe("Sent to planu.mn");
    expect(w.pending()).toBeUndefined();
  });
});

describe("all-audits import: navigation between audits stays bounded (#202's caps)", () => {
  const QUEUE = [
    { id: "EE", program: "Electrical Engineering B.E.E.", href: `${APAS}/selfservice/audit/read.html?id=EE` },
    { id: "CS", program: "Computer Science BSCompSc", href: `${APAS}/selfservice/audit/read.html?id=CS` },
    { id: "HON", program: "University Honors Program", href: `${APAS}/selfservice/audit/read.html?id=HON` },
  ];
  const gaps = (w: ReturnType<typeof world>) => w.navs.map((n, i) => (i ? n.at - w.navs[i - 1].at : Infinity)).slice(1);

  async function stuck(auto: Record<string, unknown>, url: string, audits: SiteAudit[] = []) {
    const w = world({ audits });
    await w.start();
    await w.bg({ kind: "autoState", auto }, { tab: { id: 100 }, url });
    const last = await w.follow(await w.open(url));
    return { w, last };
  }

  it("the next audit's row never shows on the list: a few spaced reloads, then the manual fallback, with the count", async () => {
    const { w, last } = await stuck({ phase: "next", queue: QUEUE, index: 1, tries: 0 }, LIST, [{ id: "OLD1", program: "1027100001", at: -1 }]);
    expect(w.navs.length).toBeGreaterThan(0);
    expect(w.navs.length).toBeLessThanOrEqual(3);
    expect(w.loads).toBeLessThanOrEqual(4);
    for (const g of gaps(w)) expect(g).toBeGreaterThanOrEqual(3000);
    expect(last.title()).toBe("APAS didn't show the audit as expected");
    expect(last.detail()).toMatch(/Your next audit didn't appear\. 1 of 3 reports already reached planu\.mn and stay there\. Open the report yourself, then click Send/);
    expect(last.labels()).toEqual(["Send this page", "Not now"]);
    expect(w.pending()?.auto ?? null).toBeNull();
  });

  it("not on the list at all: bounded as well", async () => {
    const { w, last } = await stuck({ phase: "next", queue: QUEUE, index: 1, tries: 0 }, `${APAS}/somewhere/else.html`);
    expect(w.navs.length).toBeLessThanOrEqual(3);
    for (const g of gaps(w)) expect(g).toBeGreaterThanOrEqual(3000);
    expect(last.title()).toBe("APAS didn't show the audit as expected");
  });

  it("an audit page that never shows the audit: bounded, and the fallback mentions what was already sent", async () => {
    const gone = QUEUE.map((q) => ({ ...q, href: `${APAS}/selfservice/audit/missing.html?id=${q.id}` }));
    const { w, last } = await stuck({ phase: "open", queue: gone, index: 2, tries: 0 }, `${APAS}/selfservice/audit/missing.html`);
    expect(w.navs.length).toBeLessThanOrEqual(3);
    expect(w.loads).toBeLessThanOrEqual(4);
    for (const g of gaps(w)) expect(g).toBeGreaterThanOrEqual(3000);
    expect(last.title()).toBe("APAS didn't show the audit as expected");
    expect(last.detail()).toMatch(/2 of 3 reports already reached planu\.mn/);
    expect(w.toPlanumn).toEqual([]);
  });

  it("the row of the next audit that shows up late is opened without any retry", async () => {
    const w = world({ audits: [{ id: "CS", program: "Computer Science BSCompSc", at: 3000 }] });
    w.site.ranAt = 0;
    await w.start();
    const queue = [QUEUE[0], { ...QUEUE[1] }];
    await w.bg({ kind: "autoState", auto: { phase: "next", queue, index: 1, tries: 0 } }, { tab: { id: 100 }, url: LIST });
    const p = await w.open(LIST);
    await p.advance(5000);
    expect(w.navs.map((n) => n.url)).toEqual([`${APAS}/selfservice/audit/read.html?id=CS`]);
  });
});

describe("declared programs: wait for every audit (Hadi's Claude)", () => {
  // Modelled on a real report: 4 declared rows (Honors listed twice), CS done first, the rest 70-150 s later.
  const DECLARED = ["1019600271", "1026400217", "1230100000", "1230100000"];
  const staggered = (): SiteAudit[] => [
    { id: "OLD1", program: "1027100001", at: -1 },
    { id: "CS", program: "1019600271", at: 20_000 },
    { id: "EE", program: "1026400217", at: 70_000 },
    { id: "HON1", program: "1230100000", at: 110_000 },
    { id: "HON2", program: "1230100000", at: 150_000 },
  ];

  it("sends all 4 (degree programs first) although the audits finish minutes apart", async () => {
    const w = world({ audits: staggered(), declared: DECLARED });
    await w.start();
    const last = await w.follow(await w.runAutomatically());
    expect(ids(w)).toEqual(["EE", "CS", "HON2", "HON1"]);
    expect(batches(w)).toEqual([1, 2, 3, 4].map((index) => ({ index, total: 4 })));
    expect(w.titles).toContain("1 of 4 audits ready");
    expect(w.titles).toContain("3 of 4 audits ready");
    expect(last.title()).toBe("Sent 4 reports to planu.mn");
  });

  it("without a declared-programs table the old settle rule applies: only the audits there ~30 s after the first are sent", async () => {
    const w = world({ audits: staggered() });
    await w.start();
    await w.follow(await w.runAutomatically());
    expect(ids(w)).toEqual(["CS"]);
  });

  it("when fewer audits appear than declared, whatever exists is sent at the timeout", async () => {
    const w = world({
      audits: [
        { id: "OLD1", program: "1027100001", at: -1 },
        { id: "CS", program: "1019600271", at: 1000 },
        { id: "EE", program: "1026400217", at: 4000 },
        { id: "HON1", program: "1230100000", at: 60_000 }, // after the deadline
      ],
      declared: DECLARED,
    });
    w.site.ranAt = 0;
    await w.start();
    await w.bg({ kind: "autoState", auto: { phase: "wait", baseline: ["OLD1"], startedAt: -234_000, expected: 4 } }, { tab: { id: 100 }, url: LIST });
    await w.follow(await w.open(LIST));
    expect(ids(w)).toEqual(["EE", "CS"]);
  });
});
