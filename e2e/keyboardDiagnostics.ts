import type { Page } from "@playwright/test";
import { test } from "./fixtures";

/**
 * Failure diagnostics for the keyboard-drag tests (#285; Hadi's Claude, 2026-12-15). `watchKeyboard` logs every keydown and every
 * change of the live-region text (#planumn-announcer) with timestamps; `withKeyboardDiagnostics` runs a test body and, if an assertion
 * fails, attaches the announcer text, document.activeElement and that log, then rethrows with them in the message. It never retries,
 * skips or changes an assertion.
 */
export async function watchKeyboard(page: Page) {
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __kbLog: string[] }).__kbLog = log;
    const t0 = performance.now();
    const note = (what: string) => log.push(`${Math.round(performance.now() - t0)}ms ${what}`);
    const desc = (n: EventTarget | null) => (n instanceof Element ? `${n.tagName.toLowerCase()} ${n.getAttribute("data-course-card") ?? n.getAttribute("aria-label") ?? ""}`.trim() : String(n));
    document.addEventListener("keydown", (e) => note(`keydown ${e.shiftKey ? "Shift+" : ""}${e.altKey ? "Alt+" : ""}${e.code} -> ${desc(e.target)}${e.defaultPrevented ? " (prevented)" : ""}`), true);
    let last = "";
    new MutationObserver(() => {
      const text = document.getElementById("planumn-announcer")?.textContent ?? "";
      if (text !== last) note(`announcer: ${JSON.stringify(text)}`);
      last = text;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
    note(`start, active: ${desc(document.activeElement)}`);
  });
}

export async function withKeyboardDiagnostics(page: Page, body: () => Promise<void>) {
  await watchKeyboard(page);
  try {
    await body();
  } catch (error) {
    const d = await page
      .evaluate(() => {
        const a = document.activeElement;
        return {
          announcer: document.getElementById("planumn-announcer")?.textContent ?? "(no announcer element)",
          dndLiveRegion: document.querySelector("[id^='DndLiveRegion']")?.textContent ?? "(none)",
          activeElement: a ? `${a.tagName.toLowerCase()} ${a.getAttribute("data-course-card") ?? a.getAttribute("aria-label") ?? ""}`.trim() : "none",
          events: (window as unknown as { __kbLog?: string[] }).__kbLog ?? [],
        };
      })
      .then((x) => JSON.stringify(x, null, 1), (e) => `(diagnostics failed: ${e})`);
    await test.info().attach("keyboard-diagnostics", { body: d, contentType: "application/json" });
    throw new Error(`${error instanceof Error ? error.message : error}\n\nWhat the page saw (#285):\n${d}`, { cause: error });
  }
}
