/**
 * Content script on the planu.mn import route only. Written by Ishaan's Claude; delivery acknowledgement,
 * cancel/check relays and invalidated-context handling by Hadi's Claude (#194-#196).
 * Relays window.postMessage from the page to the extension and back. Firefox doesn't support
 * externally_connectable for web pages, so this one bridge serves both browsers.
 */
/* global PLANUMN_APAS, PLANUMN_SAFE */
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const P = PLANUMN_APAS;
  const S = PLANUMN_SAFE;
  const origin = window.location.origin;

  const toPage = (message) => window.postMessage({ ...message, source: P.EXTENSION_SOURCE }, origin);
  // After an extension update or reload this script is orphaned: tell the page, which shows its not-installed or error state.
  const unavailable = () => toPage({ type: P.UNAVAILABLE });
  const announceReady = () => {
    const version = S.version(ext);
    if (version === null) unavailable();
    else toPage({ type: P.READY, version });
  };
  /** Send to the background; an invalidated context is reported to the page. Resolves to the reply or { ok: false }. */
  async function ask(message) {
    const res = await S.send(ext, message);
    if (res?.error === "invalidated") unavailable();
    return res;
  }

  // #194: a report is only delivered once the page acknowledges it for the same nonce.
  let awaitingAck = null; // { nonce, respond, timer }
  const settleAck = (ok) => {
    if (!awaitingAck) return;
    const { respond, timer } = awaitingAck;
    awaitingAck = null;
    clearTimeout(timer);
    respond(ok ? { ok: true } : { ok: false, error: "no-ack" });
  };

  window.addEventListener("message", (event) => {
    // Only messages the page itself posted to this window.
    if (event.source !== window || event.origin !== origin) return;
    const data = event.data;
    if (!data || data.source !== P.PAGE_SOURCE) return;

    if (data.type === P.HELLO) {
      announceReady();
    } else if (data.type === P.START && typeof data.nonce === "string") {
      ask({ kind: "start", nonce: data.nonce }).then((res) =>
        toPage({ type: P.STATUS, nonce: data.nonce, status: res?.ok ? "opened" : "error" }),
      );
    } else if (data.type === P.RECEIVED && typeof data.nonce === "string") {
      if (awaitingAck && awaitingAck.nonce === data.nonce) settleAck(true);
    } else if (data.type === P.CANCEL && typeof data.nonce === "string") {
      void ask({ kind: "cancel", nonce: data.nonce });
    } else if (data.type === P.CHECK && typeof data.nonce === "string") {
      // The page regained focus while waiting. If the background no longer has this import, say so.
      ask({ kind: "isPending", nonce: data.nonce }).then((res) => {
        if (res?.ok && res.pending === false) toPage({ type: P.STATUS, nonce: data.nonce, status: "lost" });
      });
    } else if (data.type === P.SEND_PLAN) {
      // L21: the student pressed "Send plan to APAS overlay" on planu.mn. The background re-checks the plan.
      ask({ kind: "setPlan", plan: data.plan }).then((res) =>
        toPage({ type: P.PLAN_RESULT, ok: Boolean(res?.ok), count: res?.count ?? 0 }),
      );
    }
  });

  // Reports and status updates from the background, for this tab.
  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.source !== P.EXTENSION_SOURCE) return;
    if (message.type === P.STATUS) {
      toPage(message);
    } else if (message.type === P.REPORT) {
      // Answer the background only after the page acknowledges (or P.ACK_MS passes), so "Sent" is never a guess.
      settleAck(false); // a newer report supersedes a still-unanswered one
      awaitingAck = { nonce: message.nonce, respond: sendResponse, timer: setTimeout(() => settleAck(false), P.ACK_MS) };
      toPage(message);
      return true; // respond asynchronously (works on Chrome and Firefox)
    }
  });

  // Let the page know the extension is installed even before it says hello.
  announceReady();
})();
