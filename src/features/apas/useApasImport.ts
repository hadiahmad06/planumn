"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addImportedAudit, clearImportedAudits, useImportedAudit } from "./importedAudit";
import { sameProgramNotes, type KeptNewerNote, type SameProgramNote } from "./heldView";
import { parseApasHtml } from "./parseReport";
import type { ApasAudit } from "@/domain/apas";
import { APAS_PROTOCOL, newNonce, pageMessage, readExtensionMessage, type ApasReport, type ReportBatch } from "./protocol";

export type ApasImportState =
  | { phase: "checking" }
  | { phase: "missing" }
  | { phase: "ready"; version: string }
  | { phase: "waiting" }
  /** `batch` is set when the extension is sending every audit of one run: more are on the way while batch.index < batch.total. */
  | { phase: "received"; report: ApasReport; batch: ReportBatch | null; sameProgram: SameProgramNote[]; keptNewer: KeptNewerNote[]; replaced: string[] }
  | { phase: "error"; message: string };

/** How long to wait for the extension's bridge to answer before showing "install the extension". */
const DETECT_MS = 1500;

/** What the page says when the extension ended or lost the import (#195). */
const STATUS_MESSAGE = {
  cancelled: "The APAS tab was closed before a report was sent.",
  error: "The extension couldn't open APAS. Try again.",
  replaced: "An import was started in another tab, so this one was stopped. Try again here if you still want it.",
  lost: "The extension no longer has this import (the browser may have restarted or the extension reloaded). Try again.",
  stopped: "The import stopped before every report arrived.",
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
  // The batch position of the last report received in this import (null: none yet, or the import is not a batch).
  const batch = useRef<ReportBatch | null>(null);
  // The audits parsed from the batch in progress, so the page can say when several were for one program.
  const batchAudits = useRef<ApasAudit[]>([]);
  // Held reports kept because an older report for the same program arrived (this import only).
  const keptNewer = useRef<KeptNewerNote[]>([]);
  // Titles of reports held before this import that it replaced, and the keys held before it.
  const replaced = useRef<{ key: string; title: string }[]>([]);
  const heldBefore = useRef<Set<string>>(new Set());

  useEffect(() => {
    // A failed import keeps the reports already held (L17): they were read from earlier, good reports.
    // Only a waiting import can fail; a received report or a ready page is left alone.
    // All-audits import: the same goes for a batch that is still waiting for its remaining reports; the ones that
    // arrived stay held, and the message says how many.
    const fail = (message: string) => {
      nonce.current = null;
      batch.current = null;
      setState((s) =>
        s.phase === "waiting"
          ? { phase: "error", message }
          : s.phase === "received" && s.batch && s.batch.index < s.batch.total
            ? { phase: "error", message: `${message} ${s.batch.index} of ${s.batch.total} reports arrived and are kept.` }
            : s,
      );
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
        if (nonce.current) fail(UNAVAILABLE_MESSAGE);
        else
          setState((s) => (s.phase === "checking" || s.phase === "ready" ? { phase: "missing" } : s));
      } else if (msg.type === APAS_PROTOCOL.STATUS) {
        if (msg.status === "opened") opened.current = true;
        else fail(STATUS_MESSAGE[msg.status]);
      } else if (msg.type === APAS_PROTOCOL.REPORT) {
        // All-audits import: reports of one batch arrive in order (1, 2, ...) with one total. Anything else is not ours: no ack.
        const b = msg.batch ?? null;
        const prev = batch.current;
        if (b && b.index !== (prev?.index ?? 0) + 1) return;
        if (b && prev && b.total !== prev.total) return;
        // Acknowledge first: the extension only tells APAS "Sent" once it hears this, for this nonce (#194).
        window.postMessage(pageMessage(APAS_PROTOCOL.RECEIVED, msg.nonce), window.location.origin);
        // The import ends with a single report or the last of a batch; until then the nonce stays, so the rest are accepted.
        const more = Boolean(b && b.index < b.total);
        if (!more) nonce.current = null;
        batch.current = more ? b : null;
        // Hold it now: with several reports in a row, the page may render only the last one.
        const parsed = parseApasHtml(msg.report.html);
        if (!prev) {
          batchAudits.current = [];
          keptNewer.current = [];
          replaced.current = [];
          heldBefore.current = new Set(useImportedAudit.getState().audits.map((a) => a.key));
        }
        const added = parsed ? addImportedAudit(parsed, msg.report.html) : null;
        // Only a report held before this import was "yours already"; within one run, the repeat is covered by sameProgram.
        if (added?.keptNewer && heldBefore.current.has(added.keptNewer.key))
          keptNewer.current.push({ title: added.keptNewer.audit.program.title, preparedOn: added.keptNewer.audit.preparedOn ?? "" });
        const swapped = added?.replaced;
        if (swapped && heldBefore.current.has(swapped.key) && !replaced.current.some((r) => r.key === swapped.key))
          replaced.current.push({ key: swapped.key, title: swapped.audit.program.title });
        if (parsed) batchAudits.current.push(parsed);
        setState({ phase: "received", report: msg.report, batch: b, sameProgram: b ? sameProgramNotes(batchAudits.current) : [], keptNewer: [...keptNewer.current], replaced: replaced.current.map((r) => r.title) });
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
    batch.current = null;
    batchAudits.current = [];
    keptNewer.current = [];
    replaced.current = [];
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
    batch.current = null;
    if (pending) window.postMessage(pageMessage(APAS_PROTOCOL.CANCEL, pending), window.location.origin);
    // A batch still waiting for the rest of its reports leaves too; the reports that arrived stay held.
    setState((s) =>
      s.phase === "waiting" || (s.phase === "received" && s.batch && s.batch.index < s.batch.total)
        ? { phase: "ready", version: version.current }
        : s,
    );
  }, []);

  const discard = useCallback(() => {
    const pending = nonce.current;
    if (pending) window.postMessage(pageMessage(APAS_PROTOCOL.CANCEL, pending), window.location.origin);
    nonce.current = null;
    batch.current = null;
    clearImportedAudits(); // C4: Discard removes every held audit, from the page and the rail
    // While the page is still looking for the extension (or didn't find it), Discard must not claim it
    // is ready (L17): only the held reports go. Otherwise the extension is known, so return to ready.
    setState((s) => (s.phase === "checking" || s.phase === "missing" ? s : { phase: "ready", version: version.current }));
  }, []);

  return { state, start, cancel, discard };
}
