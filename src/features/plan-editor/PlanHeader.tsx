"use client";

import { useState } from "react";
import type { Plan } from "@/domain/plan";
import { SaveStatus } from "@/features/plans/SaveStatus";
import { SharePlanButton } from "@/features/sharing/SharePlanButton";
import { AutofillButton } from "./AutofillButton";
import { ProgressWidget } from "@/features/requirements/ProgressWidget";
import { planActions } from "./store";
import { SendPlanButton } from "@/features/apas/SendPlanButton";
import { HealthPanel } from "./HealthPanel";
import { ViewOptions } from "./ViewOptions";

/** Inline-editable plan title (A7). Commits on blur or Enter; Escape reverts. */
function EditableTitle({ title }: { title: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) planActions.setTitle(draft.trim());
    setDraft(null);
  };
  return (
    <input
      value={draft ?? title}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => setDraft(title)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(null);
          requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur());
        }
      }}
      placeholder="Untitled plan"
      aria-label="Plan title"
      maxLength={120}
      className="min-w-56 flex-1 rounded-row bg-transparent text-[24px] leading-tight font-semibold outline-none placeholder:text-text-tertiary hover:bg-surface/60 focus:bg-surface"
    />
  );
}

export function PlanHeader({ plan }: { plan: Plan }) {
  const courseCount = plan.semesters.reduce((n, s) => n + s.courses.length, 0);
  const slotCount = plan.semesters.reduce((n, s) => n + (s.placeholders?.length ?? 0), 0);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <EditableTitle title={plan.title} />
      <div className="flex min-w-0 max-w-full flex-1 basis-[28rem] flex-wrap items-center justify-start gap-x-3 gap-y-2 text-text-secondary md:justify-end" role="group" aria-label="Plan actions">
        <span>
          {courseCount} {courseCount === 1 ? "course" : "courses"}
          {slotCount > 0 && ` + ${slotCount} ${slotCount === 1 ? "slot" : "slots"}`}
        </span>
        <SaveStatus />
        {/* B15 editor action (Ishaan's Claude): guests and saved plans alike can share a snapshot. */}
        <SharePlanButton plan={plan} compact />
        {/* B24: suggest courses for the remaining semesters (review first). */}
        <AutofillButton plan={plan} />
        <ProgressWidget plan={plan} />
        <HealthPanel plan={plan} />
        {/* L21: opt-in APAS overlay (flag-gated, shown only with the extension installed). */}
        <SendPlanButton plan={plan} />
        <ViewOptions />
      </div>
    </div>
  );
}
