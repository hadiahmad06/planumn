import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { APAS_PROTOCOL as P } from "./protocol";

// Runs the real extension scripts (background.js, bridge.js, apas.js) in VMs with a fake browser API, to test
// the hand-off fixes of #194 (acknowledged delivery), #195 (replaced and cancelled imports) and #196
// (invalidated extension context). Hadi's Claude.
const src = (f: string) => readFileSync(path.resolve(__dirname, "../../../extension/src", f), "utf8");
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

const NONCE = "a".repeat(32);
const NONCE2 = "b".repeat(32);
const SITE = "http://localhost:3350";
const APAS = "https://umn.uachieve.com";

type Msg = Record<string, unknown>;
type Sender = { tab?: { id: number }; url?: string };
type Listener = (m: Msg, s: Sender, respond: (r: unknown) => void) => unknown;

/** background.js with an in-memory storage.session, tabs, and a programmable planu.mn bridge. */
function loadBackground() {
  const store: Record<string, unknown> = {};
  const sent: { tabId: number; message: Msg }[] = [];
  const removed: number[] = [];
  const timers: (() => void)[] = [];
  const tabs = new Map<number, string>([[1, `${SITE}/plan/apas`]]);
  let nextTab = 100;
  const bridge = { reply: (_m: Msg): unknown => ({ ok: true }) };
  const gate = { create: null as Promise<void> | null, get: null as (() => Promise<unknown>) | null }; // hold tabs.create / run code during tabs.get
  let onMessage!: Listener;
  const ctx = {
    URL,
    Promise,
    Date,
    setTimeout: (fn: (...a: unknown[]) => void, _ms?: number, ...args: unknown[]) => (timers.push(() => fn(...args)), timers.length),
    chrome: {
      runtime: { onMessage: { addListener: (l: Listener) => (onMessage = l) } },
      storage: {
        session: {
          get: async (k: string) => (k in store ? { [k]: store[k] } : {}),
          set: async (o: Record<string, unknown>) => void Object.assign(store, o),
          remove: async (k: string) => void delete store[k],
        },
        local: { get: async () => ({}), set: async () => {} },
      },
      tabs: {
        create: async () => {
          const id = nextTab++;
          if (gate.create) await gate.create;
          tabs.set(id, `${APAS}/`);
          return { id };
        },
        get: async (id: number) => {
          await gate.get?.();
          if (!tabs.has(id)) throw new Error("No tab");
          return { id, url: tabs.get(id) };
        },
        update: async () => {},
        remove: async (id: number) => {
          removed.push(id);
          tabs.delete(id);
        },
        sendMessage: async (tabId: number, message: Msg) => {
          sent.push({ tabId, message });
          return bridge.reply(message);
        },
        onRemoved: { addListener: (_l: unknown) => {} },
      },
    },
  };
  const bg = src("background.js").replace("__PLANUMN_ORIGINS__", JSON.stringify(["https://planu.mn", SITE]));
  runInNewContext(`${src("protocol.js")}\n${src("inject-core.js")}\n${bg}`, ctx);
  const call = (message: Msg, sender: Sender) =>
    new Promise<Record<string, unknown>>((resolve) => onMessage(message, sender, resolve as (r: unknown) => void));
  const fromSite = (tab = 1): Sender => ({ tab: { id: tab }, url: `${SITE}/plan/apas` });
  const fromApas = (tab: number): Sender => ({ tab: { id: tab }, url: `${APAS}/selfservice/audit/read.html` });
  return { call, store, sent, removed, timers, tabs, bridge, gate, fromSite, fromApas };
}
const report = { html: "<html>APAS</html>", title: "t" };

describe("background: delivery needs the page's acknowledgement (#194)", () => {
  it("answers ok only when the bridge relays the page's ack, and sends the report to the planu.mn tab", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    const res = await b.call({ kind: "report", report }, b.fromApas(100));
    expect(res).toEqual({ ok: true });
    expect(b.sent).toHaveLength(1);
    expect(b.sent[0]).toMatchObject({ tabId: 1, message: { type: P.REPORT, nonce: NONCE } });
    expect(b.store.pendingImport).toBeUndefined(); // done: pending is cleared
  });

  it("reports page-not-listening when the page never acknowledges (reloaded: the nonce is gone)", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    b.bridge.reply = () => ({ ok: false, error: "no-ack" });
    expect(await b.call({ kind: "report", report }, b.fromApas(100))).toEqual({ ok: false, error: "page-not-listening" });
    expect(b.store.pendingImport).toBeUndefined();
  });

  it("reports page-not-listening when there is no bridge at all (tabs.sendMessage rejects)", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    b.bridge.reply = () => Promise.reject(new Error("Could not establish connection. Receiving end does not exist."));
    expect(await b.call({ kind: "report", report }, b.fromApas(100))).toEqual({ ok: false, error: "page-not-listening" });
  });

  it("gives up after ACK_MS + 1 s if the bridge never answers", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    b.bridge.reply = () => new Promise(() => {});
    const pending = b.call({ kind: "report", report }, b.fromApas(100));
    await flush();
    b.timers.at(-1)!(); // the race timer fires
    expect(await pending).toEqual({ ok: false, error: "page-not-listening" });
  });

  it("keeps the existing checks: sender must be the import's APAS tab, the planu.mn tab must still be on /plan/*", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    expect(await b.call({ kind: "report", report }, b.fromApas(555))).toEqual({ ok: false, error: "no-import" });
    expect(await b.call({ kind: "report", report }, { tab: { id: 100 }, url: "https://evil.example/" })).toEqual({ ok: false, error: "rejected" });
    b.tabs.set(1, `${SITE}/somewhere-else`);
    expect(await b.call({ kind: "report", report }, b.fromApas(100))).toEqual({ ok: false, error: "stale-tab" });
    expect(b.sent).toEqual([]);
  });

  it("never stores the report", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    await b.call({ kind: "report", report: { html: "<html>SECRET-REPORT</html>", title: "t" } }, b.fromApas(100));
    expect(JSON.stringify(b.store)).not.toContain("SECRET-REPORT");
  });
});

describe("background: all-audits import keeps the import alive between reports", () => {
  const batch = (index: number, total = 3) => ({ index, total });
  it("keeps the pending import after a confirmed report with more to come, clears it after the last, and brings planu.mn forward only then", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    expect(await b.call({ kind: "report", report, batch: batch(1) }, b.fromApas(100))).toEqual({ ok: true, more: true });
    expect(b.store.pendingImport).toMatchObject({ nonce: NONCE, delivered: 1, total: 3 });
    expect(await b.call({ kind: "report", report, batch: batch(2) }, b.fromApas(100))).toEqual({ ok: true, more: true });
    expect(await b.call({ kind: "report", report, batch: batch(3) }, b.fromApas(100))).toEqual({ ok: true });
    expect(b.store.pendingImport).toBeUndefined();
    expect(b.sent.map((s) => (s.message as { batch?: unknown }).batch)).toEqual([batch(1), batch(2), batch(3)]);
  });

  it("keeps the nonce, origin and sender checks on every report of the batch", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    await b.call({ kind: "report", report, batch: batch(1) }, b.fromApas(100));
    expect(await b.call({ kind: "report", report, batch: batch(2) }, b.fromApas(555))).toEqual({ ok: false, error: "no-import" });
    expect(await b.call({ kind: "report", report, batch: batch(2) }, { tab: { id: 100 }, url: "https://evil.example/" })).toEqual({ ok: false, error: "rejected" });
    expect(b.sent.every((s) => s.message.nonce === NONCE && s.tabId === 1)).toBe(true);
    expect(b.sent).toHaveLength(1);
  });

  it("rejects out-of-order, repeated, resized and malformed batches without sending anything", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    for (const bad of [batch(2), batch(0), batch(4), { index: 1, total: P.MAX_BATCH + 1 }, { index: "1", total: 2 }, {}])
      expect(await b.call({ kind: "report", report, batch: bad }, b.fromApas(100))).toEqual({ ok: false, error: "bad-report" });
    expect(b.sent).toEqual([]);
    await b.call({ kind: "report", report, batch: batch(1) }, b.fromApas(100));
    for (const bad of [batch(1), batch(3), batch(2, 4)])
      expect(await b.call({ kind: "report", report, batch: bad }, b.fromApas(100))).toEqual({ ok: false, error: "bad-report" });
    expect(b.sent).toHaveLength(1);
  });

  it("a failed delivery mid-batch ends the import and tells the page it stopped; the nonce-guarded clear leaves a newer import alone", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    await b.call({ kind: "report", report, batch: batch(1) }, b.fromApas(100));
    b.bridge.reply = (m) => (m.type === P.REPORT ? { ok: false, error: "no-ack" } : { ok: true });
    expect(await b.call({ kind: "report", report, batch: batch(2) }, b.fromApas(100))).toEqual({ ok: false, error: "page-not-listening" });
    expect(b.store.pendingImport).toBeUndefined();
    expect(b.sent.at(-1)!.message).toMatchObject({ type: P.STATUS, nonce: NONCE, status: "stopped" });
  });

  it("endImport (Stop, too-large page) ends the import and tells the page it stopped; only the import's APAS tab may do it", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    await b.call({ kind: "report", report, batch: batch(1) }, b.fromApas(100));
    expect(await b.call({ kind: "endImport" }, b.fromApas(555))).toEqual({ ok: false, error: "no-import" });
    expect(await b.call({ kind: "endImport" }, b.fromSite())).toEqual({ ok: false, error: "rejected" });
    expect(await b.call({ kind: "endImport" }, { tab: { id: 100 }, url: "https://evil.example/" })).toEqual({ ok: false, error: "rejected" });
    expect(b.store.pendingImport).toBeDefined();
    expect(await b.call({ kind: "endImport" }, b.fromApas(100))).toEqual({ ok: true });
    expect(b.store.pendingImport).toBeUndefined();
    expect(b.sent.at(-1)!).toMatchObject({ tabId: 1, message: { type: P.STATUS, nonce: NONCE, status: "stopped" } });
    expect(await b.call({ kind: "endImport" }, b.fromApas(100))).toEqual({ ok: false, error: "no-import" });
  });

  it("never stores a report of a batch", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    await b.call({ kind: "report", report: { html: "<html>SECRET-BATCH</html>", title: "t" }, batch: batch(1) }, b.fromApas(100));
    expect(JSON.stringify(b.store)).not.toContain("SECRET-BATCH");
  });

  it("a single report (no batch) still ends the import", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite());
    expect(await b.call({ kind: "report", report }, b.fromApas(100))).toEqual({ ok: true });
    expect(b.store.pendingImport).toBeUndefined();
  });
});

describe("background: replaced and cancelled imports (#195)", () => {
  it("a second import tells the first planu.mn tab it was replaced", async () => {
    const b = loadBackground();
    b.tabs.set(2, `${SITE}/plan/apas`);
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    await b.call({ kind: "start", nonce: NONCE2 }, b.fromSite(2));
    expect(b.sent).toEqual([{ tabId: 1, message: { type: P.STATUS, nonce: NONCE, status: "replaced", source: P.EXTENSION_SOURCE } }]);
    expect((b.store.pendingImport as { nonce: string }).nonce).toBe(NONCE2);
  });

  it("a failed notification doesn't break the new import", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    b.bridge.reply = () => Promise.reject(new Error("gone"));
    expect(await b.call({ kind: "start", nonce: NONCE2 }, b.fromSite(1))).toEqual({ ok: true });
  });

  it("cancel clears the pending import and closes the APAS tab it opened; nobody else can cancel", async () => {
    const b = loadBackground();
    b.tabs.set(2, `${SITE}/plan/apas`);
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    expect(await b.call({ kind: "cancel", nonce: NONCE }, b.fromSite(2))).toEqual({ ok: true, cancelled: false }); // wrong tab
    expect(await b.call({ kind: "cancel", nonce: NONCE2 }, b.fromSite(1))).toEqual({ ok: true, cancelled: false }); // wrong nonce
    expect(await b.call({ kind: "cancel", nonce: NONCE }, b.fromApas(100))).toEqual({ ok: false, error: "rejected" }); // APAS can't cancel
    expect(b.store.pendingImport).toBeDefined();
    expect(await b.call({ kind: "cancel", nonce: NONCE }, b.fromSite(1))).toEqual({ ok: true, cancelled: true });
    expect(b.store.pendingImport).toBeUndefined();
    expect(b.removed).toEqual([100]);
    expect(b.sent).toEqual([]); // no "cancelled" status bounced back to the page that cancelled
  });

  it("isPending says whether the extension still holds this tab's import (storage.session may be lost)", async () => {
    const b = loadBackground();
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    expect(await b.call({ kind: "isPending", nonce: NONCE }, b.fromSite(1))).toEqual({ ok: true, pending: true });
    expect(await b.call({ kind: "isPending", nonce: NONCE2 }, b.fromSite(1))).toEqual({ ok: true, pending: false });
    delete b.store.pendingImport; // storage.session lost
    expect(await b.call({ kind: "isPending", nonce: NONCE }, b.fromSite(1))).toEqual({ ok: true, pending: false });
  });
});

/** bridge.js in a fake window. `page.post` plays the page; `toPage` collects what the bridge posted. */
function loadBridge(opts: { manifestThrows?: boolean } = {}) {
  const posted: Msg[] = [];
  const timers: (() => void)[] = [];
  const winListeners: ((e: unknown) => void)[] = [];
  let onMessage!: (m: Msg, s: unknown, respond: (r: unknown) => void) => unknown;
  const win: Record<string, unknown> = {
    location: { origin: SITE },
    addEventListener: (_t: string, l: (e: unknown) => void) => winListeners.push(l),
    postMessage: (data: Msg) => posted.push(data),
  };
  const asked: Msg[] = [];
  const api = { reply: (_m: Msg): unknown => ({ ok: true }) };
  const ctx = {
    window: win,
    Promise,
    clearTimeout: () => {},
    setTimeout: (fn: () => void) => (timers.push(fn), timers.length),
    chrome: {
      runtime: {
        getManifest: () => {
          if (opts.manifestThrows) throw new Error("Extension context invalidated.");
          return { version: "9.9.9" };
        },
        sendMessage: (m: Msg) => {
          asked.push(m);
          const r = api.reply(m);
          if (r instanceof Error) throw r; // synchronous throw, like a real invalidated context
          return Promise.resolve(r);
        },
        onMessage: { addListener: (l: typeof onMessage) => (onMessage = l) },
      },
    },
  };
  runInNewContext(`${src("protocol.js")}\n${src("safe-send.js")}\n${src("bridge.js")}`, ctx);
  const fromPage = (data: Msg) => winListeners.forEach((l) => l({ source: win, origin: SITE, data: { source: P.PAGE_SOURCE, ...data } }));
  const fromBackground = (m: Msg) => {
    const replies: unknown[] = [];
    const ret = onMessage({ source: P.EXTENSION_SOURCE, ...m }, {}, (r) => replies.push(r));
    return { replies, async: ret === true };
  };
  return { posted, timers, asked, api, fromPage, fromBackground };
}
const types = (msgs: Msg[]) => msgs.map((m) => m.type);

describe("background: the pending import survives races (#198)", () => {
  it("an import replaced while a delivery awaits the ack keeps its pending state", async () => {
    const b = loadBackground();
    b.tabs.set(2, `${SITE}/plan/apas`);
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    b.bridge.reply = (m) => (m.type === P.REPORT ? new Promise(() => {}) : { ok: true }); // A's page is slow to acknowledge
    const delivery = b.call({ kind: "report", report }, b.fromApas(100));
    await flush();
    await b.call({ kind: "start", nonce: NONCE2 }, b.fromSite(2)); // B replaces A mid-delivery
    b.timers.at(-1)!(); // A's ack wait times out
    expect(await delivery).toEqual({ ok: false, error: "page-not-listening" });
    expect(b.store.pendingImport).toMatchObject({ nonce: NONCE2, planumnTabId: 2, apasTabId: 101 });
    expect(await b.call({ kind: "isPending", nonce: NONCE2 }, b.fromSite(2))).toEqual({ ok: true, pending: true });
  });

  it("the stale-tab branch clears only its own import", async () => {
    const b = loadBackground();
    b.tabs.set(2, `${SITE}/plan/apas`);
    await b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    b.tabs.set(1, `${SITE}/somewhere-else`);
    // B replaces A while the stale-tab check is looking at A's planu.mn tab.
    b.gate.get = async () => {
      b.gate.get = null;
      await b.call({ kind: "start", nonce: NONCE2 }, b.fromSite(2));
    };
    expect(await b.call({ kind: "report", report }, b.fromApas(100))).toEqual({ ok: false, error: "stale-tab" });
    await flush();
    expect(b.store.pendingImport).toMatchObject({ nonce: NONCE2 });
  });

  it("a Cancel that arrives while start awaits tabs.create closes the opened tab and leaves no pending import", async () => {
    const b = loadBackground();
    let open!: () => void;
    b.gate.create = new Promise<void>((r) => (open = r));
    const starting = b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    await flush();
    expect(await b.call({ kind: "cancel", nonce: NONCE }, b.fromSite(1))).toEqual({ ok: true, cancelled: true });
    open();
    expect(await starting).toEqual({ ok: true });
    expect(b.removed).toEqual([100]);
    expect(b.store.pendingImport).toBeUndefined();
    expect(await b.call({ kind: "report", report }, b.fromApas(100))).toEqual({ ok: false, error: "no-import" });
  });

  it("only the starting tab can cancel an import that is still opening", async () => {
    const b = loadBackground();
    b.tabs.set(2, `${SITE}/plan/apas`);
    let open!: () => void;
    b.gate.create = new Promise<void>((r) => (open = r));
    const starting = b.call({ kind: "start", nonce: NONCE }, b.fromSite(1));
    await flush();
    expect(await b.call({ kind: "cancel", nonce: NONCE }, b.fromSite(2))).toEqual({ ok: true, cancelled: false });
    open();
    await starting;
    expect(b.store.pendingImport).toMatchObject({ nonce: NONCE });
    expect(b.removed).toEqual([]);
  });
});

describe("bridge: acknowledgement relay (#194)", () => {
  it("posts the report to the page and answers the background only when the page acknowledges that nonce", async () => {
    const br = loadBridge();
    const { replies, async } = br.fromBackground({ type: P.REPORT, nonce: NONCE, report: {} });
    expect(async).toBe(true);
    expect(br.posted.at(-1)).toMatchObject({ type: P.REPORT, nonce: NONCE });
    br.fromPage({ type: P.RECEIVED, nonce: NONCE2 }); // someone else's nonce
    expect(replies).toEqual([]);
    br.fromPage({ type: P.RECEIVED, nonce: NONCE });
    expect(replies).toEqual([{ ok: true }]);
  });

  it("answers no-ack when the page says nothing for ACK_MS", () => {
    const br = loadBridge();
    const { replies } = br.fromBackground({ type: P.REPORT, nonce: NONCE, report: {} });
    br.timers.at(-1)!();
    expect(replies).toEqual([{ ok: false, error: "no-ack" }]);
    br.fromPage({ type: P.RECEIVED, nonce: NONCE }); // too late: answered once only
    expect(replies).toHaveLength(1);
  });

  it("forwards status updates without waiting", () => {
    const br = loadBridge();
    const { async } = br.fromBackground({ type: P.STATUS, nonce: NONCE, status: "replaced" });
    expect(async).toBe(false);
    expect(br.posted.at(-1)).toMatchObject({ type: P.STATUS, nonce: NONCE, status: "replaced" });
  });
});

describe("bridge: cancel, check and invalidated context (#195, #196)", () => {
  it("relays Cancel to the background", () => {
    const br = loadBridge();
    br.fromPage({ type: P.CANCEL, nonce: NONCE });
    expect(br.asked).toEqual([{ kind: "cancel", nonce: NONCE }]);
  });

  it("answers a check with status lost only when the background says it isn't pending", async () => {
    const br = loadBridge();
    br.api.reply = () => ({ ok: true, pending: true });
    br.fromPage({ type: P.CHECK, nonce: NONCE });
    await flush();
    expect(br.posted.filter((m) => m.type === P.STATUS)).toEqual([]);
    br.api.reply = () => ({ ok: true, pending: false });
    br.fromPage({ type: P.CHECK, nonce: NONCE });
    await flush();
    expect(br.posted.at(-1)).toMatchObject({ type: P.STATUS, nonce: NONCE, status: "lost" });
  });

  it("tells the page the extension is unavailable when sendMessage throws synchronously", async () => {
    const br = loadBridge();
    br.api.reply = () => new Error("Extension context invalidated.");
    br.fromPage({ type: P.START, nonce: NONCE });
    await flush();
    // unavailable comes before the generic error status, so the page shows the update message
    const kinds = types(br.posted.slice(1));
    expect(kinds[0]).toBe(P.UNAVAILABLE);
    expect(br.posted.at(-1)).toMatchObject({ type: P.STATUS, status: "error" });
  });

  it("an orphaned bridge answers hello with unavailable instead of throwing", () => {
    const br = loadBridge({ manifestThrows: true });
    expect(types(br.posted)).toEqual([P.UNAVAILABLE]);
    br.fromPage({ type: P.HELLO });
    expect(types(br.posted)).toEqual([P.UNAVAILABLE, P.UNAVAILABLE]);
  });

  it("still announces the version when healthy", () => {
    expect(loadBridge().posted[0]).toMatchObject({ type: P.READY, version: "9.9.9" });
  });
});

// ---- the APAS bar (#196, #194) ----
interface El {
  textContent: string;
  children: El[];
  listeners: Record<string, () => unknown>;
  [k: string]: unknown;
}
const el = (): El => {
  const e: El = {
    textContent: "",
    children: [],
    listeners: {},
    addEventListener(t: string, fn: () => unknown) {
      e.listeners[t] = fn;
    },
    replaceChildren(...kids: El[]) {
      e.children = kids;
    },
    append() {},
    setAttribute() {},
    classList: { toggle() {} },
    dataset: {},
    remove() {},
  };
  return e;
};

async function loadBar(sendMessage: (m: Msg) => unknown) {
  const title = el();
  const detail = el();
  const buttons = el();
  const parts: Record<string, El> = { ".title": title, ".detail": detail, ".actions": buttons };
  const host = el();
  host.getHTML = () => "<html></html>";
    host.attachShadow = () => ({ append() {}, querySelector: (sel: string) => (parts[sel] ??= el()) });
  const ctx = {
    URL,
    Promise,
    chrome: { runtime: { sendMessage } },
    document: {
      createElement: (tag: string) => (tag === "div" ? host : el()),
      createElementNS: () => el(),
        documentElement: { appendChild() {}, cloneNode: () => ({}) },
      querySelector: () => null,
      querySelectorAll: () => [],
      title: "APAS",
    },
    window: { location: { pathname: "/selfservice/audit/read.html", origin: APAS, assign() {}, reload() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } },
    setTimeout: () => 1,
    setInterval: () => 1,
    clearTimeout() {},
    clearInterval() {},
  };
  runInNewContext(`${src("protocol.js")}\n${src("safe-send.js")}\n${src("automation.js")}\n${src("apas.js")}`, ctx);
  await flush();
  const click = async (label: string) => {
    await buttons.children.find((b) => b.textContent === label)!.listeners.click();
    await flush();
  };
  return { title, detail, buttons, click };
}
const importing = (m: Msg, report?: () => unknown) => (m.kind === "isImportTab" ? { ok: true, importing: true, auto: null } : report?.() ?? { ok: true });

describe("APAS bar: invalidated extension context (#196)", () => {
  it("a synchronous throw from runtime.sendMessage no longer leaves the bar on Sending", async () => {
    const bar = await loadBar((m) => {
      if (m.kind === "report") throw new Error("Extension context invalidated.");
      return Promise.resolve(importing(m));
    });
    await bar.click("I'll pick a report");
    await bar.click("Send this report");
    expect(bar.title.textContent).toBe("planu.mn's extension was updated or reloaded");
    expect(bar.detail.textContent).toBe("Close this tab and start the import again from planu.mn.");
    expect(bar.buttons.children.map((b) => b.textContent)).toEqual(["Not now"]);
  });

  it("an async rejection with the same error gets the same state", async () => {
    const bar = await loadBar((m) => (m.kind === "report" ? Promise.reject(new Error("Extension context invalidated.")) : Promise.resolve(importing(m))));
    await bar.click("I'll pick a report");
    await bar.click("Send this report");
    expect(bar.title.textContent).toBe("planu.mn's extension was updated or reloaded");
  });

  it("other failures still offer Try again", async () => {
    const bar = await loadBar((m) => (m.kind === "report" ? Promise.reject(new Error("boom")) : Promise.resolve(importing(m))));
    await bar.click("I'll pick a report");
    await bar.click("Send this report");
    expect(bar.title.textContent).toBe("Couldn't send the report");
    expect(bar.buttons.children.map((b) => b.textContent)).toEqual(["Try again"]);
  });

  it("an invalidated context during the automatic run stops it and says so (setAuto)", async () => {
    let calls = 0;
    const bar = await loadBar((m) => {
      if (m.kind === "autoState" && ++calls >= 1) throw new Error("Extension context invalidated.");
      return Promise.resolve(importing(m));
    });
    await bar.click("Run my audit automatically");
    expect(bar.title.textContent).toBe("planu.mn's extension was updated or reloaded");
  });
});

describe("APAS bar: delivery result (#194)", () => {
  const send = async (reply: unknown) => {
    const bar = await loadBar((m) => Promise.resolve(importing(m, () => reply)));
    await bar.click("I'll pick a report");
    await bar.click("Send this report");
    return bar;
  };
  it("says Sent only when the background confirmed delivery", async () => {
    expect((await send({ ok: true })).title.textContent).toBe("Sent to planu.mn");
  });
  it("shows the closed-or-changed state when the page did not acknowledge", async () => {
    const bar = await send({ ok: false, error: "page-not-listening" });
    expect(bar.title.textContent).toBe("The planu.mn import page was closed or changed");
    expect(bar.detail.textContent).toBe("Reopen the import on planu.mn, then start again.");
  });
});
