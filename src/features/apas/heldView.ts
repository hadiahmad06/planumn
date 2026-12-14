import type { ApasAudit } from "@/domain/apas";
import { importedAuditKey, type ImportedAudit } from "./importedAudit";

/**
 * Pure helpers for the /plan/apas page after a multi-report import (Hadi's Claude).
 */

/** A degree program (not honors, lower-division or a course check). Same rule as apasProgramId and isDegreeProgram in the extension. */
export function isDegreeProgramCode(code: string): boolean {
  const c = code.trim();
  return /^1\d{9}$/.test(c) && c.slice(7) !== "000";
}

/** The held report to show first: the first degree program, else the last one received. Null when none are held. */
export function defaultViewKey(held: readonly ImportedAudit[]): string | null {
  const degree = held.find((h) => isDegreeProgramCode(h.audit.program.code));
  return (degree ?? held[held.length - 1])?.key ?? null;
}

/** The key to show: the student's choice while it is still held, else the default. */
export function viewKey(
  held: readonly ImportedAudit[],
  chosen: string | null,
): string | null {
  return chosen && held.some((h) => h.key === chosen)
    ? chosen
    : defaultViewKey(held);
}

/** Programs that more than one report of a batch was for (only the newest of each is kept). */
export interface SameProgramNote {
  title: string;
  count: number;
}

/** The programs that several of these reports (in the order received) were for. */
export function sameProgramNotes(
  audits: readonly ApasAudit[],
): SameProgramNote[] {
  const byKey = new Map<string, SameProgramNote>();
  for (const audit of audits) {
    const { key } = importedAuditKey(audit);
    const prev = byKey.get(key);
    byKey.set(key, {
      title: audit.program.title,
      count: (prev?.count ?? 0) + 1,
    });
  }
  return [...byKey.values()].filter((n) => n.count > 1);
}

/** "2 reports were for University Honors Program; the newest is kept." */
export function sameProgramText(note: SameProgramNote): string {
  return `${note.count} reports were for ${note.title}; the newest is kept.`;
}
