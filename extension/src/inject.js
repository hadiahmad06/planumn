/**
 * Content script on the APAS host (umn.uachieve.com). L21 (Hadi's Claude, 2026-12-07; Hadi approved APAS
 * injection on 2026-10-27, docs/human/roadmap.md).
 * Opt-in and read-only: nothing is drawn until the student turns the overlay on in the toolbar popup and has
 * sent a plan from planu.mn. It then adds small labels "from planu.mn" next to course lists on an audit page,
 * and a chip with a Hide button. No network requests, no form submissions, no changes to APAS's own content.
 */
/* global PLANUMN_INJECT, PLANUMN_SAFE */
(async () => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const I = PLANUMN_INJECT;

  // Only audit pages have requirement lists. Menus, the run page and the audit list get nothing.
  const isAudit = () => Boolean(document.querySelector("#audit .requirement"));

  const removeAll = () => I.undecorate(document);

  async function refresh() {
    const state = await PLANUMN_SAFE.send(ext, { kind: "injectState" }); // never throws, even once the extension was reloaded (#196)
    if (!state?.enabled || !state.plan || !isAudit()) return removeAll();
    const n = I.decorate(document, state.plan);
    const chip = document.createElement("div");
    chip.setAttribute(I.MARK, "1");
    chip.style.cssText =
      "position:fixed;z-index:2147483646;right:16px;top:16px;padding:6px 10px;border-radius:8px;border:1px solid #811331;background:#fff;color:#1a1a1a;font:13px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.18)";
    const label = document.createElement("span");
    label.textContent = `planu.mn overlay: ${n} ${n === 1 ? "course" : "courses"} from your plan labelled. `;
    const hide = document.createElement("button");
    hide.type = "button";
    hide.textContent = "Turn off";
    hide.style.cssText = "font:inherit;padding:1px 8px;border:1px solid #811331;border-radius:6px;background:#fff;color:#811331;cursor:pointer";
    hide.addEventListener("click", () => {
      try {
        void ext.storage.local.set({ [I.KEYS.ENABLED]: false });
      } catch {
        removeAll(); // extension context gone: the overlay can no longer be switched through storage, so just take it down
      }
    });
    chip.append(label, hide);
    document.documentElement.appendChild(chip);
  }

  // The switch or the plan changed (popup, or a new send from planu.mn): redraw or remove.
  ext.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (I.KEYS.ENABLED in changes || I.KEYS.REVISION in changes)) refresh();
  });
  await refresh();
  // #201 (Hadi's Claude): an audit that renders after the page loaded gets its labels too. Watches for at most 10 s, draws once when
  // #audit .requirement appears, then stops watching. Nothing is observed on a page that already has the audit.
  if (!isAudit()) {
    let watching = true;
    const stopWatching = () => {
      watching = false;
      observer.disconnect();
      clearTimeout(timer);
    };
    const observer = new MutationObserver(() => {
      if (watching && isAudit()) {
        stopWatching();
        void refresh();
      }
    });
    const timer = setTimeout(stopWatching, 10000);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
