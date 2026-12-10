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
// Clear only the import we were working on: another planu.mn tab may have replaced it while we awaited something.
async function clearPendingIf(nonce) {
  if ((await getPending())?.nonce === nonce) await clearPending();
}

// Imports whose APAS tab is still being opened (nonce -> entry). A Cancel in that window marks the entry, and
// start() then closes the tab it just opened instead of saving pending state the page no longer holds.
const starting = new Map();

function toPage(tabId, message) {
  return ext.tabs.sendMessage(tabId, { ...message, source: P.EXTENSION_SOURCE });
}

async function start(nonce, sender) {
  if (typeof nonce !== "string" || nonce.length < 16) return { ok: false, error: "bad-nonce" };
  const old = await getPending();
  const entry = { planumnTabId: sender.tab.id, cancelled: false };
  starting.set(nonce, entry);
  const apasTab = await ext.tabs.create({ url: P.APAS_URL, active: true }).finally(() => {
    if (starting.get(nonce) === entry) starting.delete(nonce);
  });
  if (entry.cancelled) {
    await ext.tabs.remove(apasTab.id).catch(() => {}); // cancelled while the tab was opening: leave nothing behind
    return { ok: true };
  }
  await setPending({ nonce, planumnTabId: sender.tab.id, apasTabId: apasTab.id, startedAt: Date.now() });
  // #195: there is one pending slot, so a new import replaces the old one. Tell the old planu.mn tab (if it is a
  // different import) so it leaves "Waiting for APAS". The old APAS tab stays open; if the student sends from it
  // anyway, deliver() says the import was closed or changed.
  if (old && old.nonce !== nonce)
    await toPage(old.planumnTabId, { type: P.STATUS, nonce: old.nonce, status: "replaced" }).catch(() => {});
  return { ok: true };
}

/**
 * #195: the student pressed Cancel on planu.mn. Only the tab that started the import may cancel it. The
 * pending state goes, and so does the APAS tab the extension opened for it: its bar could only offer a
 * Send that would fail now, and closing it also stops a running automation. Reports already held on
 * planu.mn are not touched (they live in that page, not here).
 */
async function cancel(nonce, sender) {
  const pending = await getPending();
  const opening = starting.get(nonce);
  if (opening && opening.planumnTabId === sender.tab.id) {
    opening.cancelled = true; // start() is still awaiting tabs.create; it will close the new tab
    return { ok: true, cancelled: true };
  }
  if (!pending || pending.nonce !== nonce || pending.planumnTabId !== sender.tab.id) return { ok: true, cancelled: false };
  await clearPending(); // first, so closing the tab below doesn't send a "cancelled" status back
  await ext.tabs.remove(pending.apasTabId).catch(() => {});
  return { ok: true, cancelled: true };
}

/** #195: "is my import still pending?", asked by the page when it regains focus. storage.session may have been lost. */
async function isPending(nonce, sender) {
  const pending = await getPending();
  return { ok: true, pending: Boolean(pending && pending.nonce === nonce && pending.planumnTabId === sender.tab.id) };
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

/** All-audits import: a report's { index, total } (1-based, total <= MAX_BATCH), or null if it isn't one. */
function readBatch(b) {
  if (!b || typeof b !== "object") return null;
  const { index, total } = b;
  if (!Number.isInteger(index) || !Number.isInteger(total)) return null;
  return index >= 1 && index <= total && total <= P.MAX_BATCH ? { index, total } : null;
}

/**
 * Forward one report to the planu.mn tab. A single report (no batch) ends the import. In an all-audits import
 * (batch: { index, total }) the import stays pending after a confirmed delivery while index < total and ends with the
 * last one; reports must arrive in order (1, 2, ...) with the same total. Any failed delivery ends the import, tells
 * the page ("stopped") and leaves the reports it already acknowledged where they are.
 */
async function deliver(report, rawBatch, sender) {
  const batch = rawBatch === undefined ? null : readBatch(rawBatch);
  if (rawBatch !== undefined && !batch) return { ok: false, error: "bad-report" };
  const pending = await getPending();
  if (!pending || sender.tab.id !== pending.apasTabId) return { ok: false, error: "no-import" };
  if (!(await planumnTabStillThere(pending.planumnTabId))) {
    await clearPendingIf(pending.nonce);
    return { ok: false, error: "stale-tab" };
  }
  const html = typeof report?.html === "string" ? report.html : "";
  if (!html || html.length > P.MAX_REPORT_BYTES) return { ok: false, error: "bad-report" };
  if (batch && (batch.index !== (pending.delivered ?? 0) + 1 || (pending.total && pending.total !== batch.total)))
    return { ok: false, error: "bad-report" };
  // #194: success only when the page acknowledged this nonce (background → bridge → page → bridge → here).
  // No listener (the page reloaded or navigated, so its in-memory nonce is gone), no ack within ACK_MS, or an
  // invalid report all mean the report did not arrive. The import is over either way, so its pending state goes,
  // unless a newer import replaced it during the wait. The exception is a confirmed report with more to come.
  const ack = await Promise.race([
    toPage(pending.planumnTabId, {
      type: P.REPORT,
      nonce: pending.nonce,
      report: { html, url: sender.url, title: String(report.title ?? ""), capturedAt: new Date().toISOString() },
      ...(batch ? { batch } : {}),
    }).catch(() => null),
    new Promise((resolve) => setTimeout(resolve, P.ACK_MS + 1000, null)),
  ]);
  const more = Boolean(ack?.ok && batch && batch.index < batch.total);
  if (more) {
    // Keep the import alive, but only if it is still this one (a newer import may have replaced it during the wait).
    const cur = await getPending();
    if (cur?.nonce === pending.nonce) await setPending({ ...cur, delivered: batch.index, total: batch.total });
    return { ok: true, more: true };
  }
  await clearPendingIf(pending.nonce);
  if (!ack?.ok) {
    if (batch) await toPage(pending.planumnTabId, { type: P.STATUS, nonce: pending.nonce, status: "stopped" }).catch(() => {});
    return { ok: false, error: "page-not-listening" };
  }
  await ext.tabs.update(pending.planumnTabId, { active: true }).catch(() => {});
  return { ok: true };
}

/**
 * All-audits import ended on the APAS side (Stop, or a page too large to send): only the APAS tab of the pending import
 * may end it. The pending state goes and planu.mn is told "stopped" (the reports it already holds stay there).
 */
async function endImport(sender) {
  const pending = await getPending();
  if (!pending || sender.tab.id !== pending.apasTabId) return { ok: false, error: "no-import" };
  await clearPendingIf(pending.nonce);
  if (await planumnTabStillThere(pending.planumnTabId))
    await toPage(pending.planumnTabId, { type: P.STATUS, nonce: pending.nonce, status: "stopped" }).catch(() => {});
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
  if (message?.kind === "cancel" && isPlanumnImportUrl(sender.url)) return cancel(message.nonce, sender);
  if (message?.kind === "isPending" && isPlanumnImportUrl(sender.url)) return isPending(message.nonce, sender);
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
    if (message?.kind === "endImport") return endImport(sender);
    if (message?.kind === "report") return deliver(message.report, message.batch, sender);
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
