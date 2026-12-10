import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

/**
 * #200 and #201 (Hadi's Claude): runs the real extension/src/apas.js in a VM with a fake APAS page, a virtual clock and
 * mocked extension messaging. Navigating a page "loads" apas.js again with the saved automation state, like the browser does.
 */
const src = (f: string) => readFileSync(path.resolve(__dirname, "../../../extension/src", f), "utf8");
const CODE = `${src("protocol.js")}\n${src("safe-send.js")}\n${src("automation.js")}\n${src("apas.js")}`;

interface FakeEl {
  textContent: string;
  className: string;
  children: FakeEl[];
  attrs: Record<string, string>;
  listeners: Record<string, () => unknown>;
  [k: string]: unknown;
}
interface Page {
  pathname?: string;
  /** Virtual ms after load when #audit appears (Infinity: never). */
  auditAt?: number;
  hasRun?: boolean;
  rows?: { id: string; program: string }[];
}

function harness(opts: { auto: unknown; page?: (load: number) => Page }) {
  let clock = 0;
  let focused: FakeEl | null = null;
  const state = { auto: opts.auto as unknown };
  const navs: { url: string; at: number }[] = [];
  const reloads: number[] = [];
  const reports: unknown[] = [];
  const saved: unknown[] = [];
  const session = new Map<string, string>();
  const sessionStorage = {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, v),
    removeItem: (k: string) => void session.delete(k),
  };
  const replies = { report: { ok: true } as unknown };
  let loads = 0;
  let navsAtLoad = 0;

  function el(): FakeEl {
    const e: FakeEl = {
      textContent: "",
      className: "",
      children: [],
      attrs: {},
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
      setAttribute(k: string, v: string) {
        e.attrs[k] = v;
      },
      contains: (x: FakeEl) => e.children.includes(x),
      querySelector: (sel: string) =>
        e.children.find((c) => (sel === "button.primary" ? c.className === "primary" : sel === "button")) ?? null,
      focus() {
        focused = e;
      },
      remove() {},
    };
    return e;
  }

  function loadPage() {
    const page = opts.page?.(loads) ?? { pathname: "/selfservice/audit/list.html" };
    loads++;
    const loadedAt = clock;
    const timers = new Map<number, { fn: () => unknown; at: number; every?: number }>();
    let nextId = 1;
    const parts: Record<string, FakeEl> = {};
    const part = (sel: string) => (parts[sel] ??= el());
    const host = el();
    const shadow = {
      append() {},
      querySelector: part,
      // Like a real shadow root: the focused element is only reported while it is still in the bar.
      get activeElement(): FakeEl | null {
        return focused && (focused === part(".text") || part(".actions").children.includes(focused)) ? focused : null;
      },
    };
    host.getHTML = () => "<html></html>";
    host.attachShadow = () => shadow;
    const run = page.hasRun ? { click() {} } : null;
    const ctx = {
      URL,
      chrome: {
        runtime: {
          sendMessage: async (m: { kind: string; auto?: unknown; report?: unknown }) => {
            if (m.kind === "isImportTab") return { ok: true, importing: true, auto: state.auto };
            if (m.kind === "autoState") {
              state.auto = m.auto;
              saved.push(m.auto);
            }
            if (m.kind === "report") {
              reports.push(m.report);
              return replies.report;
            }
            return { ok: true };
          },
        },
      },
      Date: { now: () => clock },
      document: {
        title: "Audit",
        createElement: (tag: string) => (tag === "div" ? host : el()),
        createElementNS: () => el(),
        documentElement: { appendChild() {}, cloneNode: () => ({}) },
        querySelector: (sel: string) => {
          if (sel === "#audit") return clock - loadedAt >= (page.auditAt ?? Infinity) ? {} : null;
          if (sel === "#runAudit") return run;
          return null;
        },
        querySelectorAll: () =>
          (page.rows ?? []).map((r) => ({
            querySelector: () => ({
              getAttribute: () => `read.html?id=${r.id}`,
              textContent: r.program,
              href: `https://umn.uachieve.com/selfservice/audit/read.html?id=${r.id}`,
            }),
          })),
      },
      window: {
        sessionStorage,
        location: {
          pathname: page.pathname ?? "/selfservice/audit/list.html",
          origin: "https://umn.uachieve.com",
          assign: (u: string) => navs.push({ url: u, at: clock }),
          reload: () => reloads.push(clock),
        },
      },
      setTimeout: (fn: () => unknown, ms: number) => (timers.set(nextId, { fn, at: clock + ms }), nextId++),
      setInterval: (fn: () => unknown, ms: number) => (timers.set(nextId, { fn, at: clock + ms, every: ms }), nextId++),
      clearTimeout: (id: number) => void timers.delete(id),
      clearInterval: (id: number) => void timers.delete(id),
    };
    const flush = async () => {
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    };
    /** Run the page's timers for `ms` virtual ms. Stops early once the page navigates away. */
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
        if (navs.length > before) return;
      }
      clock = end;
    }
    runInNewContext(CODE, ctx);
    return {
      flush,
      advance,
      title: () => part(".title").textContent,
      detail: () => part(".detail").textContent,
      buttons: () => part(".actions").children,
      labels: () => part(".actions").children.map((b) => b.textContent),
      press: async (label: string) => {
        await part(".actions").children.find((b) => b.textContent === label)!.listeners.click();
        await flush();
      },
      focusButton: (label: string) => (part(".actions").children.find((b) => b.textContent === label)!.focus as () => void)(),
      active: () => {
        const a = shadow.activeElement;
        return a === part(".text") ? "text" : (a?.textContent ?? null);
      },
      textEl: () => part(".text"),
    };
  }

  return {
    state,
    navs,
    reloads,
    reports,
    saved,
    replies,
    now: () => clock,
    get loads() {
      return loads;
    },
    async load() {
      navsAtLoad = navs.length;
      const page = loadPage();
      await page.flush();
      return page;
    },
    /** Follow navigations the way a browser would: load the next page until a page stays put for `perPage` ms. */
    async follow(first: Awaited<ReturnType<typeof loadPage>>, perPage = 60_000, maxLoads = 40) {
      let p = first;
      for (let i = 0; i < maxLoads; i++) {
        await p.advance(perPage);
        if (navs.length === navsAtLoad) return p; // this page never navigated: it settled
        p = await this.load();
      }
      return p;
    },
  };
}

const FALLBACK_TITLE = "APAS didn't show the audit as expected";

describe("#201: no automation step navigates the same target without bound", () => {
  const cases: [string, unknown, (n: number) => Page][] = [
    ["open: the audit page never has #audit", { phase: "open", queue: [{ id: "NEW1", program: "1019600271", href: "https://umn.uachieve.com/selfservice/audit/read.html?id=NEW1" }], index: 0 }, () => ({ pathname: "/selfservice/audit/read.html" })],
    ["baseline: not the list", { phase: "baseline" }, () => ({ pathname: "/somewhere/else.html" })],
    ["run: not the request page", { phase: "run", baseline: [] }, () => ({ pathname: "/somewhere/else.html" })],
    ["wait: not the list", { phase: "wait", baseline: [], startedAt: 0 }, () => ({ pathname: "/somewhere/else.html" })],
  ];
  for (const [name, auto, page] of cases) {
    it(`${name}: a few spaced tries, then the manual fallback`, async () => {
      const h = harness({ auto, page });
      const last = await h.follow(await h.load());
      expect(h.navs.length).toBeLessThanOrEqual(3);
      expect(h.navs.length).toBeGreaterThan(0); // it did try again
      expect(h.loads).toBeLessThanOrEqual(4);
      // never faster than every few seconds
      const times = h.navs.map((n) => n.at);
      for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(3000);
      // the end state: manual buttons, a clear message, the saved state cleared
      expect(last.title()).toBe(FALLBACK_TITLE);
      expect(last.detail()).toMatch(/Open the report yourself, then click Send/);
      expect(last.labels()).toEqual(["Send this page", "Not now"]);
      expect(h.state.auto).toBeNull();
    });
  }

  const OPEN = { phase: "open", queue: [{ id: "NEW1", program: "1019600271", href: "https://umn.uachieve.com/selfservice/audit/read.html?id=NEW1" }], index: 0 };
  const NO_AUDIT = () => ({ pathname: "/selfservice/audit/read.html" });

  it("shows the bar with Stop while it waits and retries (never blank), and pauses before the second navigation", async () => {
    const h = harness({ auto: OPEN, page: NO_AUDIT });
    const p = await h.load();
    expect(p.title()).toBe("Opening your audit");
    expect(p.labels()).toEqual(["Stop"]);
    expect(h.navs).toEqual([]); // it waits for the page first
    await p.advance(10_500);
    expect(h.navs.length).toBe(1);
    expect(p.title()).toBe("Opening the audit");
    expect(p.labels()).toEqual(["Stop"]);
    const p2 = await h.load();
    await p2.advance(10_500);
    expect(p2.title()).toBe("Trying again");
    expect(p2.labels()).toEqual(["Stop"]);
    expect(h.navs.length).toBe(1); // not before the pause
    await p2.advance(4000);
    expect(h.navs.length).toBe(2);
  });

  it("Stop during the wait for the audit cancels it: no navigation, state cleared", async () => {
    const h = harness({ auto: OPEN, page: NO_AUDIT });
    const p = await h.load();
    await p.advance(3000);
    await p.press("Stop");
    await p.advance(60_000);
    expect(h.navs).toEqual([]);
    expect(h.state.auto).toBeNull();
    expect(p.labels()).toEqual(["Send this page", "Not now"]);
  });

  it("Stop during the pause before a retry cancels the retry", async () => {
    const h = harness({ auto: OPEN, page: NO_AUDIT });
    await (await h.load()).advance(10_500); // first correction
    const p = await h.load();
    await p.advance(10_500);
    expect(p.title()).toBe("Trying again");
    await p.press("Stop");
    await p.advance(60_000);
    expect(h.navs.length).toBe(1);
    expect(h.state.auto).toBeNull();
  });

  it("an audit that renders late (3 s) is sent without any retry", async () => {
    const h = harness({
      auto: { phase: "open", queue: [{ id: "NEW1", program: "1019600271", href: "https://umn.uachieve.com/selfservice/audit/read.html?id=NEW1" }], index: 0 },
      page: () => ({ pathname: "/selfservice/audit/read.html", auditAt: 3000 }),
    });
    const p = await h.load();
    await p.advance(5000);
    expect(h.navs).toEqual([]);
    expect(h.reports.length).toBe(1);
    expect(p.title()).toBe("Sent to planu.mn");
    expect(h.state.auto).toBeNull();
  });

  it("the normal wait path still only reloads every 15 s and never navigates", async () => {
    const h = harness({ auto: { phase: "wait", baseline: ["old"], startedAt: 0 }, page: () => ({ pathname: "/selfservice/audit/list.html", rows: [{ id: "old", program: "1019600271" }] }) });
    const p = await h.load();
    await p.advance(14_000);
    expect(h.reloads).toEqual([]);
    await p.advance(2000);
    expect(h.reloads.length).toBe(1);
    expect(h.reloads[0]).toBeGreaterThanOrEqual(15_000);
    expect(h.navs).toEqual([]);
    expect(p.title()).toBe("Waiting for APAS to finish your audit");
  });

  it("a new audit on the list is opened once the set has settled (two more list loads, about 30 s), not before", async () => {
    const page = () => ({ pathname: "/selfservice/audit/list.html", rows: [{ id: "NEW1", program: "1019600271" }, { id: "old", program: "1019600271" }] });
    const h = harness({ auto: { phase: "wait", baseline: ["old"], startedAt: 0 }, page });
    let p = await h.load();
    await p.advance(100);
    expect(h.navs).toEqual([]); // first sight: not complete yet
    expect(p.title()).toBe("1 audit is ready so far");
    await p.advance(15_000); // the reload
    expect(h.reloads.length).toBe(1);
    p = await h.load();
    await p.advance(100);
    expect(h.navs).toEqual([]); // unchanged once
    await p.advance(15_000);
    p = await h.load();
    await p.advance(100);
    expect(h.navs.map((n) => n.url)).toEqual(["https://umn.uachieve.com/selfservice/audit/read.html?id=NEW1"]);
    expect(h.state.auto).toMatchObject({ phase: "open", index: 0, tries: 0, queue: [{ id: "NEW1", program: "1019600271" }] });
  });
});

describe("#200: keyboard focus stays in the bar", () => {
  const start = async (page: Page = { pathname: "/selfservice/audit/list.html" }) => {
    const h = harness({ auto: null, page: () => page });
    return { h, p: await h.load() };
  };

  it("moves to Stop when Run my audit automatically is pressed with the keyboard, then to the primary button after Stop", async () => {
    const { p } = await start();
    p.focusButton("Run my audit automatically");
    expect(p.active()).toBe("Run my audit automatically");
    await p.press("Run my audit automatically");
    expect(p.labels()).toEqual(["Stop"]);
    expect(p.active()).toBe("Stop");
    await p.press("Stop");
    expect(p.labels()).toEqual(["Send this page", "Not now"]);
    expect(p.active()).toBe("Send this page");
  });

  it("moves to the new primary button for I'll pick a report", async () => {
    const { p } = await start();
    p.focusButton("I'll pick a report");
    await p.press("I'll pick a report");
    expect(p.labels()).toEqual(["Send this report", "Not now"]);
    expect(p.active()).toBe("Send this report");
  });

  it("goes to the message when there are no buttons, then stays there, and lands on Try again on failure", async () => {
    const { h, p } = await start();
    await p.press("I'll pick a report");
    p.focusButton("Send this report");
    h.replies.report = { ok: false, error: "failed" };
    await p.press("Send this report");
    expect(p.labels()).toEqual(["Try again"]);
    expect(p.active()).toBe("Try again");
    h.replies.report = { ok: true };
    await p.press("Try again");
    expect(p.title()).toBe("Sent to planu.mn");
    expect(p.labels()).toEqual([]);
    expect(p.active()).toBe("text");
    expect(p.textEl().attrs.tabindex).toBe("-1");
  });

  it("doesn't steal focus when the user was not in the bar", async () => {
    const { p } = await start();
    await p.press("Run my audit automatically"); // pressed without focus in the bar (e.g. by mouse)
    expect(p.labels()).toEqual(["Stop"]);
    expect(p.active()).toBeNull();
    await p.press("Stop");
    expect(p.active()).toBeNull();
  });

  it("announces every state in the live region even when focus moves", async () => {
    const { p } = await start();
    p.focusButton("I'll pick a report");
    await p.press("I'll pick a report");
    expect(p.title()).toBe("Open the report you want, then send it");
  });

  it("a navigation made from the bar brings focus back to the bar on the next page", async () => {
    const h = harness({
      auto: { phase: "wait", baseline: ["old"], startedAt: 0 },
      page: () => ({ pathname: "/selfservice/audit/list.html", rows: [{ id: "old", program: "1019600271" }] }),
    });
    const p = await h.load();
    p.focusButton("Stop");
    await p.advance(16_000); // the 15 s reload of the wait step
    expect(h.reloads.length).toBe(1);
    const next = await h.load();
    expect(next.active()).toBe("Stop");
  });
});
