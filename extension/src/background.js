/**
 * Background (Chrome service worker / Firefox event page). Written by Ishaan's Claude.
 * Opens APAS for an import started on planu.mn, then forwards the report the student chose to send
 * back to that planu.mn tab. Nothing is stored except the pending import's tab ids and nonce.
 */
/* global PLANUMN_APAS, PLANUMN_INJECT, importScripts */
if (typeof importScripts === "function") importScripts("protocol.js", "inject-core.js"); // Chrome service worker

const ext = globalThis.browser ?? globalThis.chrome;
const P = PLANUMN_APAS;
// Filled in by build.mjs: the planu.mn origins this build talks to.
const PLANUMN_ORIGINS = __PLANUMN_ORIGINS__;

const PENDING_KEY = "pendingImport";

function isPlanumnImportUrl(url) {
  try {
    const u = new URL(url);
    return PLANUMN_ORIGINS.includes(u.origin) && u.pathname.startsWith(P.PLANUMN_PATH_PREFIX);
  } catch {
    return false;
  }
}

function isApasUrl(url) {
  try {
    return new URL(url).origin === P.APAS_ORIGIN;
  } catch {
    return false;
  }
}

// storage.session survives the service worker stopping while the student is in SSO/Duo.
const getPending = async () => (await ext.storage.session.get(PENDING_KEY))[PENDING_KEY] ?? null;
const setPending = (pending) => ext.storage.session.set({ [PENDING_KEY]: pending });
const clearPending = () => ext.storage.session.remove(PENDING_KEY);

function toPage(tabId, message) {
  return ext.tabs.sendMessage(tabId, { ...message, source: P.EXTENSION_SOURCE });
}

async function start(nonce, sender) {
  if (typeof nonce !== "string" || nonce.length < 16) return { ok: false, error: "bad-nonce" };
  const apasTab = await ext.tabs.create({ url: P.APAS_URL, active: true });
  await setPending({ nonce, planumnTabId: sender.tab.id, apasTabId: apasTab.id, startedAt: Date.now() });
  return { ok: true };
}

/** Is the planu.mn tab that started the import still open on the import route? */
async function planumnTabStillThere(tabId) {
  try {
    const tab = await ext.tabs.get(tabId);
    return Boolean(tab.url && isPlanumnImportUrl(tab.url));
  } catch {
    return false;
  }
}

async function deliver(report, sender) {
  const pending = await getPending();
  if (!pending || sender.tab.id !== pending.apasTabId) return { ok: false, error: "no-import" };
  if (!(await planumnTabStillThere(pending.planumnTabId))) {
    await clearPending();
    return { ok: false, error: "stale-tab" };
  }
  const html = typeof report?.html === "string" ? report.html : "";
  if (!html || html.length > P.MAX_REPORT_BYTES) return { ok: false, error: "bad-report" };
  await toPage(pending.planumnTabId, {
    type: P.REPORT,
    nonce: pending.nonce,
    report: { html, url: sender.url, title: String(report.title ?? ""), capturedAt: new Date().toISOString() },
  });
  await clearPending();
  await ext.tabs.update(pending.planumnTabId, { active: true }).catch(() => {});
  return { ok: true };
}

// L21 (Hadi's Claude): the plan the student sent for the APAS overlay. Course codes and terms only, kept in
// storage.session (gone when the browser closes), never the report and never sent anywhere.
const INJECT = PLANUMN_INJECT.KEYS;
const bumpRevision = () => ext.storage.local.set({ [INJECT.REVISION]: Date.now() });

async function setPlan(plan) {
  const clean = PLANUMN_INJECT.sanitizePlan(plan, P.MAX_PLAN_COURSES);
  if (!clean) return { ok: false, error: "bad-plan" };
  await ext.storage.session.set({ [INJECT.PLAN]: clean });
  await bumpRevision();
  return { ok: true, count: clean.courses.length };
}

/** What an APAS tab may draw: nothing unless the student switched the overlay on and sent a plan. */
async function injectState() {
  const enabled = (await ext.storage.local.get(INJECT.ENABLED))[INJECT.ENABLED] === true;
  const plan = enabled ? ((await ext.storage.session.get(INJECT.PLAN))[INJECT.PLAN] ?? null) : null;
  return { ok: true, enabled, plan };
}

async function handle(message, sender) {
  if (!sender.tab || !sender.url) return { ok: false, error: "no-tab" };
  if (message?.kind === "setPlan" && isPlanumnImportUrl(sender.url)) return setPlan(message.plan);
  if (message?.kind === "injectState" && isApasUrl(sender.url)) return injectState();
  if (message?.kind === "start" && isPlanumnImportUrl(sender.url)) return start(message.nonce, sender);
  if (isApasUrl(sender.url)) {
    if (message?.kind === "isImportTab") {
      const pending = await getPending();
      const importing = Boolean(pending && pending.apasTabId === sender.tab.id);
      return { ok: true, importing, auto: importing ? (pending.auto ?? null) : null };
    }
    // Audit automation progress (Hadi's Claude): which step the import tab is on. Ids and a time only,
    // never report content. null = the student chose to pick a report themselves (or pressed Stop).
    if (message?.kind === "autoState") {
      const pending = await getPending();
      if (!pending || pending.apasTabId !== sender.tab.id) return { ok: false, error: "no-import" };
      await setPending({ ...pending, auto: message.auto ?? null });
      return { ok: true };
    }
    if (message?.kind === "report") return deliver(message.report, sender);
  }
  return { ok: false, error: "rejected" };
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handle(message, sender).then(sendResponse, () => sendResponse({ ok: false, error: "failed" }));
  return true; // respond asynchronously (works on Chrome and Firefox)
});

// If the student closes the APAS tab, tell planu.mn so it stops waiting.
ext.tabs.onRemoved.addListener(async (tabId) => {
  const pending = await getPending();
  if (!pending || pending.apasTabId !== tabId) return;
  await clearPending();
  if (await planumnTabStillThere(pending.planumnTabId))
    await toPage(pending.planumnTabId, { type: P.STATUS, nonce: pending.nonce, status: "cancelled" }).catch(() => {});
});
