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

/** A held report kept because an older report for its program arrived. */
export interface KeptNewerNote {
  title: string;
  preparedOn: string;
}

const list = (items: string[]) =>
  items.length < 3
    ? items.join(" and ")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** What the latest import did to reports already held or sent twice (Hadi's Claude). */
export interface ImportNoticeInput {
  /** Programs that several reports of this import were for. */
  sameProgram: readonly SameProgramNote[];
  /** Titles of reports held before this import that it replaced with newer ones. */
  replaced: readonly string[];
  /** Held reports kept because the incoming one for that program was older. */
  keptNewer: readonly KeptNewerNote[];
}

/** One short notice (up to three sentences, usually one or two) for the latest import, or null when nothing was replaced or kept. */
export function importNotice({
  sameProgram,
  replaced,
  keptNewer,
}: ImportNoticeInput): string | null {
  const sentences: string[] = [];
  if (replaced.length)
    sentences.push(
      `Replaced ${replaced.length === 1 ? "1 report" : `${replaced.length} reports`} you'd already added (${replaced.join(", ")}) with the newer ${replaced.length === 1 ? "one" : "ones"}.`,
    );
  if (sameProgram.length) {
    const counts = sameProgram.map((n, i) =>
      i === 0
        ? `${n.count} reports were for ${n.title}`
        : `${n.count} for ${n.title}`,
    );
    sentences.push(
      `${list(counts)}. Kept the newest${sameProgram.length > 1 ? " of each" : ""}.`,
    );
  }
  if (keptNewer.length === 1) {
    const n = keptNewer[0];
    sentences.push(
      `Kept your newer ${n.title} report${n.preparedOn ? ` (${n.preparedOn})` : ""}; the one you just sent is older.`,
    );
  } else if (keptNewer.length > 1) {
    sentences.push(
      `Kept your newer ${list(keptNewer.map((n) => n.title))} reports; the ones you just sent are older.`,
    );
  }
  return sentences.length ? sentences.join(" ") : null;
}
