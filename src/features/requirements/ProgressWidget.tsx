"use client";

import type { Plan } from "@/domain/plan";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { useAudit } from "./useAudit";

/** "13 / 25 requirements met" in the plan header (A26). Same units as the rail's x/y counts. */
export function ProgressWidget({ plan }: { plan: Plan }) {
  const { met, total, results } = useAudit(plan);
  if (results.length === 0 || total === 0) {
    // Programs are still loading: hold the chip's space so the header does not reflow when it appears (CLS).
    return plan.programs.length > 0 ? <span aria-hidden className="inline-block min-h-8 min-w-[10.5rem] max-sm:hidden" /> : null;
  }
  return (
    <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 text-[13px] whitespace-nowrap text-text-secondary" title="Requirements met across your programs">
      <ProgressRing value={met} total={total} size={16} />
      <span>
        <strong className="text-text-primary">{met}</strong>/{total} requirements
      </span>
    </span>
  );
}
