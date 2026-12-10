/**
 * Shared constants for the planu.mn APAS import extension (B1 step 1). Written by Ishaan's Claude.
 * The page-side copy lives in src/features/apas/protocol.ts; src/features/apas/protocol.test.ts
 * fails if the two drift apart.
 */
// A global on purpose: content scripts and Firefox background scripts share it by load order.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
var PLANUMN_APAS = {
  // window.postMessage between the planu.mn page and the bridge content script
  PAGE_SOURCE: "planumn-page",
  EXTENSION_SOURCE: "planumn-extension",
  HELLO: "planumn:apas:hello",
  READY: "planumn:apas:ready",
  START: "planumn:apas:start",
  STATUS: "planumn:apas:status",
  REPORT: "planumn:apas:report",
  // Hand-off fixes (Hadi's Claude, #194-#196). RECEIVED: the page acknowledges a report for its nonce (page → bridge).
  // CANCEL: the student left the waiting state. CHECK: "is my import still pending?" (both page → bridge).
  // UNAVAILABLE: the bridge's extension context is gone (updated or reloaded); no nonce needed, it carries no data.
  RECEIVED: "planumn:apas:received",
  CANCEL: "planumn:apas:cancel",
  CHECK: "planumn:apas:check",
  UNAVAILABLE: "planumn:apas:unavailable",
  // L21 (Hadi's Claude): the student sends their plan to the extension, which may show it on APAS pages.
  SEND_PLAN: "planumn:apas:send-plan",
  PLAN_RESULT: "planumn:apas:plan-result",
  // Where the import starts. [unverified] exact landing path; One Stop links the host root.
  APAS_URL: "https://umn.uachieve.com/",
  APAS_ORIGIN: "https://umn.uachieve.com",
  // The bridge only runs on the import route (Hadi's review of #28).
  PLANUMN_PATH_PREFIX: "/plan/",
  MAX_REPORT_BYTES: 5 * 1024 * 1024,
  MAX_PLAN_COURSES: 400,
  // How long the bridge waits for the page's RECEIVED before the background reports a failed delivery.
  ACK_MS: 3000,
  // All-audits import (Hadi's Claude): the most reports one import may deliver. A report message may carry
  // batch: { index, total } (1-based); the import stays open until index === total.
  MAX_BATCH: 8,
};
