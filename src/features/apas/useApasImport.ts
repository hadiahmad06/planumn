"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearImportedAudits } from "./importedAudit";
import { APAS_PROTOCOL, newNonce, pageMessage, readExtensionMessage, type ApasReport } from "./protocol";

export type ApasImportState =
  | { phase: "checking" }
  | { phase: "missing" }
  | { phase: "ready"; version: string }
  | { phase: "waiting" }
  | { phase: "received"; report: ApasReport }
  | { phase: "error"; message: string };

/** How long to wait for the extension's bridge to answer before showing "install the extension". */
const DETECT_MS = 1500;

/** What the page says when the extension ended or lost the import (#195). */
const STATUS_MESSAGE = {
  cancelled: "The APAS tab was closed before a report was sent.",
  error: "The extension couldn't open APAS. Try again.",
  replaced: "An import was started in another tab, so this one was stopped. Try again here if you still want it.",
  lost: "The extension no longer has this import (the browser may have restarted or the extension reloaded). Try again.",
} as const;
const UNAVAILABLE_MESSAGE = "The planu.mn extension was updated or reloaded. Reload this page, then try again.";

/**
 * Talks to the APAS import extension through window.postMessage (B1 step 1). Owned by Ishaan's Claude.
 * The received report lives only in this hook's React state: it is never written to storage or sent
 * to a server, and it's gone when the tab closes or `discard()` runs. The import's nonce lives only in a ref
 * too (#194): a reload loses it on purpose, so a report that arrives after a reload is never acknowledged
 * and the extension tells the APAS tab it wasn't delivered.
 */
export function useApasImport() {
  const [state, setState] = useState<ApasImportState>({ phase: "checking" });
  const nonce = useRef<string | null>(null);
  const version = useRef("");
  // True once the extension confirmed it opened APAS for the current nonce: before that, "not pending" is just a race.
  const opened = useRef(false);

  useEffect(() => {
    // A failed import keeps the reports already held (L17): they were read from earlier, good reports.
    // Only a waiting import can fail; a received report or a ready page is left alone.
    const fail = (message: string) => {
      nonce.current = null;
      setState((s) => (s.phase === "waiting" ? { phase: "error", message } : s));
    };
    const self = { origin: window.location.origin, window };
    const onMessage = (event: MessageEvent) => {
      const msg = readExtensionMessage(event, self, nonce.current);
      if (!msg) return;
      if (msg.type === APAS_PROTOCOL.READY) {
        version.current = msg.version;
        setState((s) => (s.phase === "checking" || s.phase === "missing" ? { phase: "ready", version: msg.version } : s));
      } else if (msg.type === APAS_PROTOCOL.UNAVAILABLE) {
        // The bridge lost its extension (update or reload). Mid-import that is an error with a way out; before
        // an import it's the not-installed state, whose Reload button is the fix.
        nonce.current = null;
        setState((s) =>
          s.phase === "waiting"
            ? { phase: "error", message: UNAVAILABLE_MESSAGE }
            : s.phase === "checking" || s.phase === "ready"
              ? { phase: "missing" }
              : s,
        );
      } else if (msg.type === APAS_PROTOCOL.STATUS) {
        if (msg.status === "opened") opened.current = true;
        else fail(STATUS_MESSAGE[msg.status]);
      } else if (msg.type === APAS_PROTOCOL.REPORT) {
        // Acknowledge first: the extension only tells APAS "Sent" once it hears this, for this nonce (#194).
        window.postMessage(pageMessage(APAS_PROTOCOL.RECEIVED, msg.nonce), window.location.origin);
        nonce.current = null; // one report per import
        setState({ phase: "received", report: msg.report });
      }
    };
    // #195: the extension can lose its pending import (browser restart, extension reload) without telling
    // anyone. When the student comes back to this tab, ask whether the import is still pending.
    const check = () => {
      if (nonce.current && opened.current && document.visibilityState === "visible")
        window.postMessage(pageMessage(APAS_PROTOCOL.CHECK, nonce.current), window.location.origin);
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    window.postMessage(pageMessage(APAS_PROTOCOL.HELLO), window.location.origin);
    const timer = setTimeout(() => setState((s) => (s.phase === "checking" ? { phase: "missing" } : s)), DETECT_MS);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      clearTimeout(timer);
    };
  }, []);

  const start = useCallback(() => {
    nonce.current = newNonce();
    opened.current = false;
    // B1 multi-audit: starting keeps the reports already held (listed on the page), so a second program's
    // report can join them; a report for a program already held replaces it once it arrives. If this
    // import fails, the held reports stay.
    setState({ phase: "waiting" });
    window.postMessage(pageMessage(APAS_PROTOCOL.START, nonce.current), window.location.origin);
  }, []);

  /**
   * Leave the waiting state (#195). Tells the extension to drop the pending import (and close the APAS tab it
   * opened). Unlike `discard`, the reports already held stay. Only acts while waiting.
   */
  const cancel = useCallback(() => {
    const pending = nonce.current;
    nonce.current = null;
    if (pending) window.postMessage(pageMessage(APAS_PROTOCOL.CANCEL, pending), window.location.origin);
    setState((s) => (s.phase === "waiting" ? { phase: "ready", version: version.current } : s));
  }, []);

  const discard = useCallback(() => {
    const pending = nonce.current;
    if (pending) window.postMessage(pageMessage(APAS_PROTOCOL.CANCEL, pending), window.location.origin);
    nonce.current = null;
    clearImportedAudits(); // C4: Discard removes every held audit, from the page and the rail
    // While the page is still looking for the extension (or didn't find it), Discard must not claim it
    // is ready (L17): only the held reports go. Otherwise the extension is known, so return to ready.
    setState((s) => (s.phase === "checking" || s.phase === "missing" ? s : { phase: "ready", version: version.current }));
  }, []);

  return { state, start, cancel, discard };
}
