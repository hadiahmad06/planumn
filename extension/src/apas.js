/**
 * Content script on the APAS host only (umn.uachieve.com). Written by Ishaan's Claude; audit
 * automation added by Hadi's Claude (Hadi's decision, 2026-10-27).
 * It can't run on the UMN login pages, so running at all means the student finished SSO.
 * In the tab the extension opened, it shows a bar. The student chooses: run a new audit automatically
 * (request it, wait for it, open it and send it), or open a report and click Send themselves.
 */
/* global PLANUMN_APAS, PLANUMN_AUTO, PLANUMN_SAFE, PLANUMN_LOGO */
(async () => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const P = PLANUMN_APAS;
  const A = PLANUMN_AUTO;
  // #196: every message goes through this. It never throws (runtime.sendMessage throws synchronously once the
  // extension was updated or reloaded) and answers { ok: false, error: "invalidated" | "failed" } instead.
  const sendToExtension = (message) => PLANUMN_SAFE.send(ext, message);

  const status = await sendToExtension({ kind: "isImportTab" });
  if (!status?.importing) return; // an APAS tab the student opened themselves: do nothing

  const host = document.createElement("div");
  host.id = "planumn-apas-bar";
  const root = host.attachShadow({ mode: "closed" });
  // Palette mirrors src/app/globals.css (the extension can't load the site's CSS). Visual polish by Hadi's Claude.
  // Built with createElement/createElementNS only (AMO's linter flags every HTML-string assignment). Each icon is a fresh node per call.
  const SVG_NS = "http://www.w3.org/2000/svg";
  const h = (tag, attrs = {}, ...children) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const svg = (tag, attrs = {}, ...children) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const ICON = {
    check: () => svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M4 8.3l2.8 2.8L12 5.4", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })),
    alert: () => svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M8 3.3v5M8 12.7v.01", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" })),
    info: () => svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M8 7.5V12M8 4.5v.5", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" })),
    spin: () => svg("svg", { class: "spin", viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("circle", { cx: "8", cy: "8", r: "6", fill: "none", stroke: "currentColor", "stroke-opacity": ".25", "stroke-width": "2" }), svg("path", { d: "M8 2a6 6 0 0 1 6 6", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" }), svg("circle", { class: "still", cx: "8", cy: "8", r: "2", fill: "currentColor" })),
    // Step indicator: the ring fills the whole 20px circle (viewBox 20, r 9 + 2px stroke), so it sits on the circle's border.
    stepSpin: () => svg("svg", { class: "spin", viewBox: "0 0 20 20", "aria-hidden": "true" }, svg("circle", { cx: "10", cy: "10", r: "9", fill: "none", stroke: "var(--step)", "stroke-width": "2" }), svg("path", { d: "M10 1a9 9 0 0 1 9 9", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" }), svg("circle", { class: "still", cx: "10", cy: "10", r: "3", fill: "currentColor" })),
    chevron: () => svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M4 6.5l4 4 4-4", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })),
  };
  const CSS = `
      :host { all: initial; }
      * { box-sizing: border-box; }
      .card { --bg: #ffffff; --soft: #f3e4df; --text: #1a1414; --sub: #4f4747; --line: #d4c4c0; --step: #8a7e7e; --accent: #811331; --on-accent: #ffffff;
              --accent-soft: #f4dde3; --ok: #176b3a; --ok-soft: #e3f3e9; --bad: #a82e22; --warn: #8a5a12; --tone: var(--accent);
              position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; width: min(460px, calc(100vw - 32px));
              background: var(--bg); color: var(--text); border: 1px solid var(--line); border-top: 3px solid var(--tone);
              border-radius: 12px; box-shadow: 0 12px 32px rgba(26,20,20,.28), 0 2px 6px rgba(26,20,20,.16);
              font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; text-align: left; }
      @media (prefers-color-scheme: dark) {
        .card { --bg: #211b1e; --soft: #171316; --text: #f4eaee; --sub: #c8b8be; --line: #68535c; --step: #8a7a82; --accent: #f2a4b8; --on-accent: #211b1e;
                --accent-soft: #4b2937; --ok: #80cba3; --ok-soft: #203b2c; --bad: #f1a19b; --warn: #e9b964;
                box-shadow: 0 12px 32px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.4); }
      }
      .card[data-tone="ok"] { --tone: var(--ok); }
      .card[data-tone="error"] { --tone: var(--bad); }
      .card[data-tone="warn"] { --tone: var(--warn); }
      @media (max-width: 480px) { .card { left: 8px; right: 8px; bottom: 8px; width: auto; } }
      .head { display: flex; align-items: center; gap: 8px; padding: 8px 8px 0 12px; }
      .mark { width: 24px; height: 24px; flex: none; display: block; border-radius: 50%; }
      .brand { font-weight: 650; letter-spacing: .01em; flex: 1; line-height: 1; }
      .brand span { color: var(--accent); }
      .body { padding: 6px 14px 12px; }
      .row { display: flex; gap: 10px; align-items: flex-start; }
      .ind { width: 22px; height: 22px; flex: none; border-radius: 50%; display: grid; place-items: center; color: var(--tone); margin-top: 1px; }
      .ind svg { width: 20px; height: 20px; }
      .card[data-tone="info"] .ind.static { background: var(--accent-soft); color: var(--accent); }
      .card[data-tone="info"] .ind.static svg { width: 14px; height: 14px; }
      .card[data-tone="ok"] .ind, .card[data-tone="error"] .ind, .card[data-tone="warn"] .ind { background: var(--tone); color: var(--bg); }
      .card[data-tone="ok"] .ind svg, .card[data-tone="error"] .ind svg, .card[data-tone="warn"] .ind svg { width: 14px; height: 14px; }
      .text { flex: 1; min-width: 0; }
      .title { font-weight: 600; font-size: 15px; overflow-wrap: anywhere; }
      .detail { margin: 2px 0 0; color: var(--sub); overflow-wrap: anywhere; }
      .detail:empty, .timer:empty { display: none; }
      .timer { margin: 6px 0 0; font-size: 12px; color: var(--sub); font-variant-numeric: tabular-nums; }
      .steps { list-style: none; margin: 12px 0 0; padding: 0; display: flex; }
      .steps[hidden] { display: none; }
      .steps li { flex: 1; min-width: 0; text-align: center; position: relative; font-size: 11px; color: var(--sub); padding-top: 24px; }
      .steps li::before { content: ""; position: absolute; top: 9px; left: calc(-50% + 12px); width: calc(100% - 24px); height: 2px; background: var(--step); }
      .steps li:first-child::before { display: none; }
      .steps li.done::before, .steps li.now::before { background: var(--ok); }
      .steps .dot { position: absolute; z-index: 1; top: 0; left: calc(50% - 10px); width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center;
                    background: var(--bg); border: 2px solid var(--step); color: var(--sub); }
      .steps .dot svg { display: block; width: 14px; height: 14px; }
      .steps li.done .dot { background: var(--ok); border-color: var(--ok); color: var(--bg); }
      .steps li.now .dot { border-color: transparent; color: var(--accent); }
      .steps li.now .dot svg { position: absolute; inset: -2px; width: 20px; height: 20px; }
      .steps li.now { color: var(--text); font-weight: 600; }
      .steps li.bad .dot { background: var(--bad); border-color: var(--bad); color: var(--bg); }
      .steps li.bad .dot svg { position: static; width: 14px; height: 14px; }
      .steps li.bad { color: var(--bad); font-weight: 600; }
      .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 0; }
      .actions:empty { display: none; }
      button { font: inherit; font-weight: 600; min-height: 32px; min-width: 32px; padding: 4px 14px; border-radius: 6px; cursor: pointer;
               border: 1px solid var(--line); background: var(--bg); color: var(--text); }
      button:hover { background: var(--soft); }
      button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
      button.primary:hover { filter: brightness(.9); }
      @media (prefers-color-scheme: dark) { button.primary:hover { filter: brightness(1.1); } }
      button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .min-btn { border: none; background: none; padding: 0; width: 32px; height: 32px; display: grid; place-items: center; color: var(--sub); }
      .min-btn svg { width: 18px; height: 18px; transition: transform .15s; }
      .card.min .min-btn svg { transform: rotate(180deg); }
      .card.min .steps, .card.min .detail, .card.min .timer { display: none; }
      .card.min .body { padding-top: 2px; }
      .spin { animation: spin 0.9s linear infinite; }
      .still { display: none; }
      @keyframes spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .spin { animation: none; } .still { display: block; } .min-btn svg { transition: none; } }
  `;
  const card = h("div", { class: "card", role: "region", "aria-label": "planu.mn import", "data-tone": "info" },
    h("div", { class: "head" },
      h("img", { class: "mark", width: "24", height: "24", alt: "" }),
      h("span", { class: "brand" }, "planu", h("span", {}, ".mn")),
      h("button", { type: "button", class: "min-btn", "aria-expanded": "true", "aria-label": "Minimize planu.mn panel" }, ICON.chevron()),
    ),
    h("div", { class: "body" },
      h("div", { class: "row" },
        h("span", { class: "ind" }),
        h("div", { class: "text" }, h("div", { class: "title" }), h("p", { class: "detail" }), h("p", { class: "timer" })),
      ),
      h("ol", { class: "steps", "aria-label": "Import steps" }),
      h("div", { class: "actions" }),
    ),
    h("div", { class: "sr", role: "status", "aria-live": "polite" }),
  );
  root.append(h("style", {}, CSS), card);
  const $ = (sel) => root.querySelector(sel);
  // The logo is a data: URI from logo-data.js (made by extension/icons/make-icons.py), so no web_accessible_resources are needed.
  if (typeof PLANUMN_LOGO === "string") $(".mark").src = PLANUMN_LOGO;
  else $(".mark").hidden = true;
  const indEl = $(".ind");
  const titleEl = $(".title");
  const detailEl = $(".detail");
  const timerEl = $(".timer");
  const stepsEl = $(".steps");
  const buttons = $(".actions");
  const textEl = $(".text");
  const live = $(".sr");
  const minBtn = $(".min-btn");
  // Minimized stays minimized across the page loads of the automatic run: kept in this tab's sessionStorage (APAS origin only).
  const MIN_KEY = "planumn-bar-min";
  const store = (fn) => {
    try {
      return fn(window.sessionStorage);
    } catch {
      return null;
    }
  };
  const setMin = (min) => {
    card.classList.toggle("min", min);
    minBtn.setAttribute("aria-expanded", String(!min));
    minBtn.setAttribute("aria-label", min ? "Expand planu.mn panel" : "Minimize planu.mn panel");
  };
  const forgetMin = () => store((s) => s.removeItem(MIN_KEY));
  minBtn.addEventListener("click", () => {
    const min = !card.classList.contains("min");
    setMin(min);
    store((s) => (min ? s.setItem(MIN_KEY, "1") : s.removeItem(MIN_KEY)));
  });
  if (store((s) => s.getItem(MIN_KEY)) === "1") setMin(true);
  document.documentElement.appendChild(host);

  // The steps of the automatic run, in order. "Signed in" is always done: this script only runs after SSO.
  const STEPS = ["Signed in", "Request", "Wait", "Open", "Send"];
  const TONE_ICON = { info: ICON.info, work: ICON.spin, ok: ICON.check, error: ICON.alert, warn: ICON.alert };
  let ticker = null;
  // #200: keyboard focus. show() replaces the buttons, so a focused button would vanish and focus would drop to the page.
  // A navigation made while focus was in the bar leaves a flag, so the next page's first state takes focus back.
  const FOCUS_KEY = "planumn-bar-focus";
  let refocus = store((s) => {
    const was = s.getItem(FOCUS_KEY) === "1";
    s.removeItem(FOCUS_KEY);
    return was;
  }) === true;
  const focusInBar = () => {
    const a = root.activeElement;
    return Boolean(a && (a === textEl || buttons.contains(a)));
  };
  const markFocus = () => {
    if (focusInBar()) store((s) => s.setItem(FOCUS_KEY, "1"));
  };

  /**
   * One state of the bar. tone: info | work | ok | error | warn. steps: {at, bad?, all?} shows the stepper.
   * timerFrom: a start time (ms) to show elapsed time from; it is not announced.
   * quiet: don't announce this state (the next one carries the same news, e.g. "Sending 2 of 3" is announced once).
   */
  function show(title, actions = [], { tone = "info", detail = "", steps = null, timerFrom = null, quiet = false } = {}) {
    const hadFocus = focusInBar() || refocus;
    refocus = false;
    if (ticker) clearInterval(ticker);
    ticker = null;
    card.dataset.tone = tone === "work" ? "info" : tone;
    indEl.replaceChildren(TONE_ICON[tone]());
    indEl.classList.toggle("static", tone === "info");
    titleEl.textContent = title;
    detailEl.textContent = detail;
    stepsEl.hidden = !steps;
    stepsEl.replaceChildren();
    if (steps) {
      STEPS.forEach((label, i) => {
        const at = steps.all ? STEPS.length : steps.at;
        const li = document.createElement("li");
        li.className = i < at ? "done" : i === at ? (steps.bad ? "bad" : "now") : "";
        if (i === at) li.setAttribute("aria-current", "step");
        const dot = document.createElement("span");
        dot.className = "dot";
        const icon = i < at ? ICON.check : i === at ? (steps.bad ? ICON.alert : ICON.stepSpin) : null;
        if (icon) dot.append(icon());
        const text = document.createElement("span");
        text.textContent = label;
        const state = document.createElement("span");
        state.className = "sr";
        state.textContent = i < at ? " (done)" : i === at ? (steps.bad ? " (problem)" : " (in progress)") : " (to do)";
        li.append(dot, text, state);
        stepsEl.append(li);
      });
    }
    if (timerFrom) {
      const tick = () => {
        const s = Math.max(0, Math.floor((Date.now() - timerFrom) / 1000));
        const mmss = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
        timerEl.textContent = `Elapsed ${mmss(s)} · we stop looking after ${mmss(Math.round(A.WAIT_MS / 1000))}`;
      };
      tick();
      ticker = setInterval(tick, 1000);
    } else timerEl.textContent = "";
    buttons.replaceChildren(
      ...actions.map(({ label, kind = "secondary", onClick }) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = kind;
        b.textContent = label;
        b.addEventListener("click", onClick);
        return b;
      }),
    );
    // Only if focus was in the bar: the new primary button, else the first (Stop while automating), else the message itself.
    if (hadFocus) {
      const target = buttons.querySelector("button.primary") ?? buttons.querySelector("button") ?? textEl;
      if (target === textEl) textEl.setAttribute("tabindex", "-1");
      target.focus();
    }
    // One announcement per state change; the elapsed timer above is deliberately outside the live region.
    if (!quiet) live.textContent = detail ? `${title}. ${detail}` : title;
  }

  // #196: the extension was updated or reloaded under this tab. Nothing here can reach it any more, so stop
  // the run and say what to do. Returns true if that was the cause.
  let dead = false;
  function invalidated(res, steps = null) {
    if (res?.error !== "invalidated") return false;
    dead = true;
    stopped = true;
    for (const t of timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    timers.clear();
    show("planu.mn's extension was updated or reloaded", [{ label: "Not now", onClick: () => host.remove() }], {
      tone: "error",
      detail: "Close this tab and start the import again from planu.mn.",
      steps,
    });
    return true;
  }

  const setAuto = async (auto) => {
    const res = await sendToExtension({ kind: "autoState", auto });
    invalidated(res);
    return res;
  };

  // Stop must cancel whatever step is running: its timers, navigations and saved state (review fix
  // from Michael's Codex on #72). Every automation timer, navigation and state write goes through these.
  let stopped = false;
  const timers = new Set();
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!stopped) fn();
    }, ms);
    timers.add(t);
  };
  const every = (fn, ms) => {
    const t = setInterval(() => {
      if (!stopped) fn();
    }, ms);
    timers.add(t);
    return () => {
      clearInterval(t);
      timers.delete(t);
    };
  };
  /** Save the step unless stopped. If Stop landed while saving, clear the state again. */
  async function save(auto) {
    if (stopped) return false;
    await setAuto(auto);
    if (stopped) {
      await setAuto(null);
      return false;
    }
    return true;
  }
  const navigate = (url) => {
    if (stopped) return;
    markFocus();
    window.location.assign(url);
  };
  const go = (path) => navigate(new URL(path, window.location.origin).href);

  // True while the automatic run drives the bar: then every state shows the step indicator.
  let autoMode = false;
  const stepsAt = (at, extra = {}) => (autoMode ? { at, ...extra } : null);

  // The page's own HTML as one string, same text as the old whole-element read. A wrapper around a deep clone lets
  // getHTML() (Firefox 128+, Chrome 125+) write the <html> element itself; older browsers fall back to XMLSerializer.
  const pageHtml = () => {
    const wrap = document.createElement("div");
    wrap.append(document.documentElement.cloneNode(true));
    return typeof wrap.getHTML === "function" ? wrap.getHTML() : new XMLSerializer().serializeToString(wrap.firstChild);
  };

  // All-audits import: how far the batch is ({ sent, total } while a queue of audits is being sent), for Stop and the fallbacks.
  let progress = null;
  const sentNote = () =>
    progress && progress.total > 1
      ? `${progress.sent} of ${progress.total} reports already reached planu.mn and stay there.`
      : "";

  /**
   * The batch ends on this side (too-large page, Stop): tell the background to end the pending import and tell planu.mn
   * ("stopped"), so the site leaves "stay on this page". Delivery failures don't need it: the background ended those itself.
   */
  async function endImport() {
    const res = await sendToExtension({ kind: "endImport" });
    invalidated(res);
  }

  /** One audit of the batch failed to deliver: the batch ends (the background already ended the import) and the bar says how far it got. */
  async function failBatch(res, auto) {
    const n = auto.index + 1;
    const total = auto.queue.length;
    stopped = true;
    for (const t of timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    timers.clear();
    await setAuto(null);
    if (dead) return;
    if (res?.error === "too-large") {
      await endImport();
      if (dead) return;
    }
    const gone = res?.error === "stale-tab" || res?.error === "no-import" || res?.error === "page-not-listening";
    progress = { sent: auto.index, total };
    show(gone ? "The planu.mn import page was closed or changed" : `Couldn't send report ${n} of ${total}`, [{ label: "Not now", onClick: () => host.remove() }], {
      tone: "error",
      detail: `${sentNote()} The rest weren't sent. Reopen the import on planu.mn to start again.`,
      steps: stepsAt(4, { bad: true }),
    });
  }

  /** Send the page. `auto` is the saved batch state when sending one audit of a run ({ queue, index }); null for a manual send. */
  async function send(auto = null) {
    const item = auto ? auto.queue[auto.index] : null;
    const n = auto ? auto.index + 1 : 0;
    const total = auto ? auto.queue.length : 0;
    show(item && total > 1 ? `Sending ${n} of ${total}: ${item.program}` : "Sending to planu.mn…", [], {
      tone: "work",
      detail: "Your report goes to your planu.mn tab only.",
      steps: stepsAt(4),
    });
    const html = pageHtml();
    if (html.length > P.MAX_REPORT_BYTES) {
      if (total > 1) return failBatch({ error: "too-large" }, auto);
      show("This page is too large to send", [{ label: "Send again", kind: "primary", onClick: () => send(auto) }], {
        tone: "error",
        detail: "Open a single APAS report and try again.",
        steps: stepsAt(4, { bad: true }),
      });
      return;
    }
    const res = await sendToExtension({
      kind: "report",
      report: { html, title: document.title },
      ...(total > 1 ? { batch: { index: n, total } } : {}),
    });
    if (invalidated(res, stepsAt(4, { bad: true }))) return;
    if (res?.ok && total > 1 && n < total) {
      // Delivered, and more are queued: back to the list for the next one.
      progress = { sent: n, total };
      if (await save({ phase: "next", queue: auto.queue, index: n, tries: 0 })) go(A.LIST_PATH);
      return;
    }
    if (res?.ok) {
      if (total > 1 && !(await save(null))) return;
      forgetMin();
      show(total > 1 ? `Sent ${total} reports to planu.mn` : "Sent to planu.mn", [], {
        tone: "ok",
        detail: "You can close this tab.",
        steps: autoMode ? { at: 0, all: true } : null,
      });
      return;
    }
    if (total > 1) return failBatch(res, auto);
    if (res?.error === "stale-tab" || res?.error === "no-import" || res?.error === "page-not-listening")
      show("The planu.mn import page was closed or changed", [], {
        tone: "error",
        detail: "Reopen the import on planu.mn, then start again.",
        steps: stepsAt(4, { bad: true }),
      });
    else
      show("Couldn't send the report", [{ label: "Try again", kind: "primary", onClick: () => send(auto) }], {
        tone: "error",
        detail: "Nothing was sent. Check that your planu.mn tab is still open, then try again.",
        steps: stepsAt(4, { bad: true }),
      });
  }

  function manual() {
    autoMode = false;
    show("Open the report you want, then send it", [
      { label: "Send this report", kind: "primary", onClick: () => void send() },
      { label: "Not now", onClick: () => host.remove() },
    ], { detail: "Nothing is sent to planu.mn until you click Send." });
  }

  async function stop(text, tone = "info", detail, byStudent = false) {
    stopped = true;
    autoMode = false;
    forgetMin();
    for (const t of timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    timers.clear();
    await setAuto(null);
    if (dead) return;
    if (byStudent && progress && progress.total > 1) {
      // The student pressed Stop mid-batch: end the import for good, so planu.mn doesn't keep waiting for reports that will not come.
      await endImport();
      if (dead) return;
      show(text ?? "Stopped", [{ label: "Not now", onClick: () => host.remove() }], {
        tone,
        detail: detail ?? `${sentNote()} The rest weren't sent. Reopen the import on planu.mn to start again.`.trim(),
      });
      return;
    }
    show(text ?? "Stopped", [
      { label: "Send this page", kind: "primary", onClick: () => void send() },
      { label: "Not now", onClick: () => host.remove() },
    ], { tone, detail: detail ?? `${sentNote()} Open the report you want, then send it yourself, or close this tab.`.trim() });
  }
  const stopButton = { label: "Stop", onClick: () => void stop(undefined, "info", undefined, true) };

  /**
   * Completed audits on the list page, newest first: [{ id, program, code, href }]. program is the link's text (what the bar
   * shows; textContent only, cut to 80 characters); code is a 10-digit APAS program code found in the row, if any.
   */
  function completedAudits() {
    return [...document.querySelectorAll("#JobQueueRun tbody tr")].flatMap((tr) => {
      const a = tr.querySelector('a[href*="read.html"]');
      const id = a ? A.auditId(a.getAttribute("href")) : null;
      if (!id) return [];
      return [{ id, program: a.textContent.trim().slice(0, 80), code: /(?<!\d)\d{10}(?!\d)/.exec(String(tr.textContent ?? ""))?.[0] ?? "", href: a.href }];
    });
  }

  /**
   * How many declared programs "Run Declared Programs" will run (Hadi's Claude): the rows of the create page's table whose
   * header has "Degree Program". textContent only. null when the page shows no such table or rows.
   */
  function declaredPrograms() {
    const run = document.querySelector("#runAudit");
    const section = run && run.closest ? run.closest("form, fieldset, section") : null;
    const tables = [...document.querySelectorAll("table")].map((t) => {
      const trs = [...t.querySelectorAll("tr")];
      const head = trs.find((tr) => tr.querySelector("th")) ?? null;
      const headers = head ? [...head.querySelectorAll("th, td")].map((c) => String(c.textContent ?? "")) : [];
      const rows = trs.filter((tr) => tr !== head).map((tr) => String(tr.querySelector("td, th")?.textContent ?? ""));
      return { headers, rows, inSection: Boolean(section && section.contains(t)) };
    });
    return A.declaredCount(tables);
  }

  /**
   * #201 (Hadi's Claude): resolves true once test() holds, false after ms or when Stop was pressed. A poll, so a page that
   * renders late still counts; it is counted in ticks as well as clock time, so a throttled background tab can't shorten it.
   */
  function waitFor(test, ms) {
    return new Promise((resolve) => {
      if (test()) return resolve(true);
      const end = Date.now() + ms;
      let ticks = 0;
      const cancel = every(() => {
        ticks++;
        const ok = !stopped && test();
        if (ok || stopped || ticks * 250 >= ms || Date.now() >= end) {
          cancel();
          resolve(ok);
        }
      }, 250);
    });
  }

  /**
   * #201: the page wasn't what this step expects. The first correction is a normal move (the run starts on whatever APAS page
   * the student landed on, so it goes to the list) and happens at once. Every further one waits A.NAV_GAP_MS, so the tab can never
   * reload faster than that, and a step gets at most A.MAX_TRIES corrections (the count lives in the saved state, so it survives the
   * page loads). After that it falls back to the manual Send. what names the missing page for the messages.
   */
  async function retryStep(auto, at, what, again) {
    const tries = (auto.tries ?? 0) + 1;
    if (tries > A.MAX_TRIES)
      return stop(
        "APAS didn't show the audit as expected",
        "error",
        [`${what[0].toUpperCase()}${what.slice(1)} didn't appear.`, sentNote(), "Open the report yourself, then click Send."].filter(Boolean).join(" "),
      );
    const first = tries === 1;
    show(first ? `Opening ${what}` : "Trying again", [stopButton], {
      tone: "work",
      detail: first ? "" : `APAS didn't show ${what} yet. Trying again in a few seconds.`,
      steps: stepsAt(at),
    });
    if (!(await save({ ...auto, tries }))) return;
    if (first) again();
    else later(again, A.NAV_GAP_MS);
  }

  async function automate(auto) {
    autoMode = true;
    const kind = A.pageKind(window.location.pathname, Boolean(document.querySelector("#audit")));

    // 1. Note the audits that already exist, so the new one can be told apart without trusting clocks.
    if (auto.phase === "baseline") {
      if (kind !== "list") return retryStep(auto, 1, "the list of your audits", () => go(A.LIST_PATH));
      show("Starting", [stopButton], { tone: "work", detail: "Checking your existing audits first.", steps: stepsAt(1) });
      if (!(await save({ phase: "run", baseline: completedAudits().map((r) => r.id), tries: 0 }))) return;
      return go(A.CREATE_PATH);
    }

    // 2. Request New APAS → Run Declared Programs.
    if (auto.phase === "run") {
      if (kind !== "create") return retryStep(auto, 1, "the request page", () => go(A.CREATE_PATH));
      show("Requesting your audit", [stopButton], { tone: "work", detail: "Running Run Declared Programs for you.", steps: stepsAt(1) });
      if (!(await waitFor(() => document.querySelector("#runAudit"), A.EXPECT_MS))) {
        if (stopped) return;
        return stop("Couldn't find APAS's Run Declared Programs button", "error", "Run it yourself, open the audit, then click Send.");
      }
      const run = document.querySelector("#runAudit");
      // How many audits this click creates (null: the page shows no declared-programs table), so the wait knows when all are there.
      const expected = declaredPrograms();
      if (!(await save({ ...auto, phase: "wait", startedAt: Date.now(), tries: 0, expected }))) return;
      markFocus(); // APAS navigates on its own after this click
      run.click();
      // If APAS doesn't move on by itself, go to the list where finished audits appear.
      later(() => go(`${A.LIST_PATH}?autoPoll=true`), 10000);
      return;
    }

    // 3. Wait on the list until the audits this run created have all appeared (the completeness rule, heuristics.md section 8:
    // as many new audits as declared programs when the create page showed that count; otherwise the set of new audits is
    // unchanged across A.SETTLE_LOADS list loads in a row after the first one appears; at the timeout, whatever appeared is sent). Then queue them: degree programs first.
    if (auto.phase === "wait") {
      if (kind !== "list") return retryStep(auto, 2, "the list of your audits", () => go(`${A.LIST_PATH}?autoPoll=true`));
      let busy = false;
      let first = true; // the first look on this page is a load; the 2 s polls after it are not
      let seen = auto.seen ?? null; // { ids, stable }, saved so it survives the reloads
      let shown = -1;
      const expected = typeof auto.expected === "number" && auto.expected > 0 ? Math.min(Math.floor(auto.expected), A.MAX_BATCH) : null;
      let finishing = false; // the set is complete: no more reloads
      const render = (n) => {
        shown = n;
        const title = !n
          ? "Waiting for APAS to finish your audit"
          : expected
            ? `${n} of ${expected} ${expected === 1 ? "audit" : "audits"} ready`
            : `${n} ${n === 1 ? "audit is" : "audits are"} ready so far`;
        show(title, [stopButton], {
          tone: "work",
          detail: `${n ? (expected ? "Waiting for the rest. " : "Checking whether APAS adds more. ") : "This can take a few minutes. "}We reload APAS's list every ${(A.RELOAD_MS * 3) / 1000}\u00a0seconds.`,
          steps: stepsAt(2),
          timerFrom: auto.startedAt ?? Date.now(),
        });
      };
      const check = async () => {
        if (stopped || busy) return stopped;
        busy = true;
        try {
          return await checkOnce();
        } finally {
          busy = false;
        }
      };
      const checkOnce = async () => {
        const isLoad = first;
        first = false;
        const fresh = A.pickNewAudits(completedAudits(), auto.baseline);
        const timedOut = Date.now() - (auto.startedAt ?? Date.now()) > A.WAIT_MS;
        if (fresh.length === 0) {
          if (timedOut) {
            await stop("APAS is taking longer than usual", "warn", "When your audit finishes, open it and click Send.");
            return true;
          }
          return false;
        }
        const next = A.complete(seen, fresh.map((r) => r.id), isLoad, expected);
        if (next.done || timedOut) {
          finishing = true;
          const queue = fresh.map((r) => ({ id: r.id, program: r.program || "APAS audit", href: r.href }));
          progress = { sent: 0, total: queue.length };
          show(queue.length > 1 ? `Found ${queue.length} audits` : "Your audit is ready", [stopButton], {
            tone: "work",
            detail: "Opening the first one now.",
            steps: stepsAt(3),
          });
          if (await save({ phase: "open", queue, index: 0, tries: 0 })) {
            // Leaving: the pending 15 s reload (and the polls) must not race the navigation.
            for (const t of timers) {
              clearTimeout(t);
              clearInterval(t);
            }
            timers.clear();
            navigate(queue[0].href);
          }
          return true;
        }
        const changed = !seen || seen.stable !== next.stable || seen.ids.length !== next.ids.length || next.ids.some((id) => !seen.ids.includes(id));
        seen = { ids: next.ids, stable: next.stable };
        if (changed && !(await save({ ...auto, seen }))) return true;
        if (shown !== seen.ids.length) render(seen.ids.length);
        return false;
      };
      if (await check()) return;
      if (shown < 0) render(0);
      const cancel = every(async () => {
        if (await check()) cancel();
      }, 2000);
      // The list refreshes itself; reload anyway in case it stopped polling.
      later(() => {
        if (finishing) return;
        markFocus();
        window.location.reload();
      }, A.RELOAD_MS * 3);
      return;
    }

    // 4. Back on the list after sending one: find the next audit's row and open it.
    if (auto.phase === "next") {
      const item = auto.queue?.[auto.index];
      if (!item) return stop();
      progress = { sent: auto.index, total: auto.queue.length };
      if (kind !== "list") return retryStep(auto, 3, "the list of your audits", () => go(A.LIST_PATH));
      show(`Sending ${auto.index + 1} of ${auto.queue.length}: ${item.program}`, [stopButton], {
        tone: "work",
        detail: "Finding it on APAS's list.",
        steps: stepsAt(3),
        quiet: true,
      });
      const row = () => completedAudits().find((r) => r.id === item.id);
      if (!(await waitFor(row, A.EXPECT_MS))) {
        if (stopped) return;
        return retryStep(auto, 3, "your next audit", () => go(A.LIST_PATH));
      }
      if (await save({ phase: "open", queue: auto.queue, index: auto.index, tries: 0 })) navigate(row().href);
      return;
    }

    // 5. On an audit: send it. The audit may render after the page loads, so give it a moment before judging the page.
    if (auto.phase === "open") {
      const item = auto.queue?.[auto.index];
      if (!item) return stop();
      const total = auto.queue.length;
      progress = { sent: auto.index, total };
      show(total > 1 ? `Sending ${auto.index + 1} of ${total}: ${item.program}` : "Opening your audit", [stopButton], {
        tone: "work",
        detail: total > 1 ? "Opening it in APAS." : "Waiting for APAS to show it.",
        steps: stepsAt(3),
        quiet: total > 1,
      });
      if (!(await waitFor(() => document.querySelector("#audit"), A.EXPECT_MS))) {
        if (stopped) return;
        return retryStep(auto, 3, "the audit", () => navigate(item.href));
      }
      if (total === 1 && !(await save(null))) return; // a single audit: the run is over before it is sent, as before
      return send(auto);
    }
    return stop();
  }

  if (status.auto) {
    void automate(status.auto);
    return;
  }
  show("Send your APAS audit to planu.mn", [
    {
      label: "Run my audit automatically",
      kind: "primary",
      onClick: async () => {
        autoMode = true;
        show("Starting", [stopButton], { tone: "work", detail: "Checking your existing audits first.", steps: stepsAt(1) });
        const auto = { phase: "baseline" };
        if (await save(auto)) void automate(auto);
      },
    },
    { label: "I'll pick a report", onClick: manual },
  ], { detail: "Run a fresh audit and send it automatically, or open a report yourself and send it." });
})();
