import { cn } from "@/components/ui/cn";

/**
 * Placeholders that hold the rail's space while a program loads (#214, Hadi's Claude, 2026-12-10).
 *
 * Everything below the requirement list (the finders, Lib Ed coverage) used to jump down ~220px when the
 * program arrived. The rows copy `RequirementItem`'s collapsed header (card, 20px ring, `py-2.5`) so they
 * are as tall as the real ones. They carry no names or numbers (nothing stale or invented), are
 * `aria-hidden`, and only pulse when the user hasn't asked for reduced motion. Screen readers get the
 * status line instead.
 */

/** Rows shown when the program's size isn't known yet: a typical major. */
const DEFAULT_ROWS = 5;
const HINT_PREFIX = "planumn:requirement-rows:";

/** How many requirements this program had the last time it loaded in this browser (only a number; no content). */
export function rememberedRowCount(programId: string): number {
  try {
    const n = Number(window.localStorage.getItem(HINT_PREFIX + programId));
    return Number.isInteger(n) && n > 0 && n <= 40 ? n : DEFAULT_ROWS;
  } catch {
    return DEFAULT_ROWS;
  }
}

export function rememberRowCount(programId: string, rows: number) {
  try {
    if (rows > 0) window.localStorage.setItem(HINT_PREFIX + programId, String(rows));
  } catch {
    /* Storage can be blocked or full; the skeleton falls back to the default. */
  }
}

const BAR = "rounded-full bg-sunken animate-pulse motion-reduce:animate-none";

/** The requirement list of a loading program: a polite status for assistive tech, silent rows for the eye. */
export function RequirementRowsSkeleton({ programId }: { programId: string }) {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        Loading requirements
      </p>
      <ul aria-hidden className="flex flex-col gap-1.5">
        {Array.from({ length: rememberedRowCount(programId) }, (_, i) => (
          <li key={i} className="rounded-card bg-surface shadow-card">
            <div className="flex items-center gap-2.5 py-2.5 pr-3 pl-3">
              <span className={cn("size-5 shrink-0", BAR)} />
              {/* A text-line tall box, so the row matches one line of the name. */}
              <span className="flex min-w-0 flex-1 items-center">
                <span className={cn("h-3 w-3/5", BAR)} />
                <span className="invisible">&nbsp;</span>
              </span>
              <span className={cn("h-2.5 w-7 shrink-0", BAR)} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A finder's list while it counts: `rows` silent two-line entries (a course chip over its target chips). */
export function FinderRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex flex-col gap-1">
          <span className="flex h-6 items-center max-lg:h-6">
            <span className={cn("h-3 w-2/3", BAR)} />
          </span>
          <span className="flex h-4 items-center">
            <span className={cn("h-2.5 w-1/2", BAR)} />
          </span>
        </li>
      ))}
    </ul>
  );
}
