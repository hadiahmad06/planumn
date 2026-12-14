import { create } from "zustand";
import type { ApasAudit } from "@/domain/apas";
import { apasPreparedTime, apasProgramId } from "@/domain/apasPlan";
import { useAuthStore } from "@/features/auth/useAuth";
import { PROGRAM_OPTIONS } from "@/features/requirements/programOptions";

/**
 * The APAS audits parsed on /plan/apas, kept for building one plan from several reports (B1 multi-audit)
 * and for the requirements rail's "APAS says" lines (Phase C/C4). Written by Hadi's Claude.
 *
 * **Memory only**: a module-level store, so it survives moving from /plan/apas into the editor in the same
 * tab (client-side navigation) and is gone on reload or when the tab closes. It is never written to
 * browser storage, a plan, Supabase or the server, which keeps the privacy promise in
 * docs/agent/apas-research.md §3.
 *
 * One audit per program (APAS shows one program per report), keyed by the planu.mn program it maps to
 * (`apasProgramId`), or by its APAS code when it maps to none. A second report for the same program
 * replaces the first. Cleared when the signed-in account changes (sign-out, sign-in, switching accounts),
 * because sign-out only refreshes the page and module state would otherwise outlive it (review fix on
 * #89). Also cleared by Discard. A failed import or a page that isn't an audit keeps the reports already held, and one report can be removed on its own.
 */
export interface ImportedAudit {
  /** The mapped planu.mn program id, or `apas:<APAS code>` when it maps to none. */
  key: string;
  /** The mapped planu.mn program id, if any. */
  programId: string | null;
  audit: ApasAudit;
  /** The report's page as received, for "Save copies"; memory only, like the audit. Absent when not known. */
  html?: string;
}

interface ImportedAuditStore {
  /** In import order; a replaced program keeps its place. */
  audits: ImportedAudit[];
}

const PROGRAM_IDS = PROGRAM_OPTIONS.map((p) => p.id);

export const useImportedAudit = create<ImportedAuditStore>()(() => ({
  audits: [],
}));

/** How an audit is held: its mapped program, else its APAS code. */
export function importedAuditKey(
  audit: ApasAudit,
  programIds: readonly string[] = PROGRAM_IDS,
  html?: string,
): ImportedAudit {
  const programId = apasProgramId(audit.program.code, programIds);
  return {
    key:
      programId ??
      `apas:${audit.program.code.trim() || audit.program.title.trim()}`,
    programId,
    audit,
    ...(html === undefined ? {} : { html }),
  };
}

/** What adding an audit did to one already held for the same program (both null: nothing was held, or the same audit again). */
export interface AddResult {
  /** The held report this one replaced. */
  replaced: ImportedAudit | null;
  /** The held report that was kept because it is newer than this one. */
  keptNewer: ImportedAudit | null;
}

/**
 * Hold a parsed audit, replacing any audit already held for the same program, in place. Unless the held one has a
 * strictly newer "Prepared On" than this one (both readable): then the held one stays and it is returned, so the
 * page can say so. Equal or unreadable dates: the incoming report replaces.
 */
export function addImportedAudit(audit: ApasAudit, html?: string): AddResult {
  const next = importedAuditKey(audit, PROGRAM_IDS, html);
  const result: AddResult = { replaced: null, keptNewer: null };
  useImportedAudit.setState(({ audits }) => {
    const at = audits.findIndex((a) => a.key === next.key);
    if (at < 0) return { audits: [...audits, next] };
    const held = audits[at];
    if (held.audit === audit) return { audits };
    const heldTime = apasPreparedTime(held.audit.preparedOn);
    const newTime = apasPreparedTime(audit.preparedOn);
    if (heldTime !== null && newTime !== null && heldTime > newTime) {
      result.keptNewer = held;
      return { audits };
    }
    result.replaced = held;
    return { audits: audits.map((a, i) => (i === at ? next : a)) };
  });
  return result;
}

/** Forget every held audit (Discard, another account). A failed or non-audit import keeps them. */
export function clearImportedAudits() {
  if (useImportedAudit.getState().audits.length)
    useImportedAudit.setState({ audits: [] });
}

/** Forget one held audit, by its key (the per-report Remove button). */
export function removeImportedAudit(key: string) {
  useImportedAudit.setState(({ audits }) =>
    audits.some((a) => a.key === key)
      ? { audits: audits.filter((a) => a.key !== key) }
      : { audits },
  );
}

/** The held audit for a planu.mn program, if any. */
export function importedAuditFor(
  audits: readonly ImportedAudit[],
  programId: string,
): ApasAudit | null {
  return audits.find((a) => a.programId === programId)?.audit ?? null;
}

// The first answer after loading only says who is already signed in, so it doesn't count as a change.
useAuthStore.subscribe((next, prev) => {
  if (!prev.loading && (next.user?.id ?? null) !== (prev.user?.id ?? null))
    clearImportedAudits();
});
