"use client";

import { useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { DotsIcon, HistoryIcon, DownloadIcon } from "@/components/ui/icons";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { useIsMobile } from "@/hooks/useIsMobile";
import { CatalogUpdates } from "@/features/catalog-changes/CatalogUpdates";
import { ExportPlanButton, ExportStatus, useExportPlan } from "@/features/export/ExportPlanButton";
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
      className="w-full rounded-row bg-transparent text-[24px] leading-tight font-semibold outline-none placeholder:text-text-tertiary hover:bg-surface/60 focus:bg-surface"
    />
  );
}

/**
 * Plan header (Hadi's Claude). Three tiers: the one primary action (Autofill), secondary actions (Share,
 * Export PDF), and a status cluster (progress, plan check, catalog updates, view) beside a muted line
 * under the title with the course count and save status. Below 768px Export PDF and Catalog updates
 * move into a "More" menu so the schedule stays above the fold.
 */
export function PlanHeader({ plan }: { plan: Plan }) {
  const courseCount = plan.semesters.reduce((n, s) => n + s.courses.length, 0);
  const slotCount = plan.semesters.reduce((n, s) => n + (s.placeholders?.length ?? 0), 0);
  const mobile = useIsMobile();
  const exporter = useExportPlan();
  const [catalogRequest, setCatalogRequest] = useState(0);
  const moreTrigger = useRef<HTMLButtonElement>(null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-[19rem] flex-1 flex-col gap-0.5 max-sm:min-w-0 max-sm:basis-full">
          <EditableTitle title={plan.title} />
          <p className="flex flex-wrap items-center gap-x-2 px-1 text-[13px] text-text-secondary [&>span:not([role=status])]:whitespace-nowrap">
            <span>
              {courseCount} {courseCount === 1 ? "course" : "courses"}
              {slotCount > 0 && ` + ${slotCount} ${slotCount === 1 ? "slot" : "slots"}`}
            </span>
            <span aria-hidden>·</span>
            <SaveStatus />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-lg:max-w-full" role="group" aria-label="Plan actions">
          {/* B24: suggest courses for the remaining semesters (review first). */}
          <AutofillButton plan={plan} />
          {/* B15 editor action (Ishaan's Claude): guests and saved plans alike can share a snapshot. */}
          <SharePlanButton plan={plan} compact />
          {mobile ? (
            <>
              <Menu
                trigger={
                  <button ref={moreTrigger} type="button" aria-label="More plan actions" className={buttonClasses({ variant: "secondary", size: "sm", className: "px-3" })}>
                    <DotsIcon />
                  </button>
                }
              >
                <MenuItem onSelect={() => void exporter.download()} disabled={exporter.pending || !exporter.plan}>
                  <span className="flex items-center gap-2"><DownloadIcon /> {exporter.pending ? "Preparing PDF…" : "Export PDF"}</span>
                </MenuItem>
                <MenuItem onSelect={() => setCatalogRequest((n) => n + 1)}>
                  <span className="flex items-center gap-2"><HistoryIcon /> Catalog updates</span>
                </MenuItem>
              </Menu>
              <CatalogUpdates hideTrigger openRequest={catalogRequest} returnFocusTo={moreTrigger} />
            </>
          ) : (
            <ExportPlanButton exporter={exporter} />
          )}
        </div>
      </div>
      <ExportStatus exporter={exporter} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2 max-lg:max-w-full" role="group" aria-label="Plan status">
          <ProgressWidget plan={plan} />
          <HealthPanel plan={plan} />
          {!mobile && <CatalogUpdates />}
          {/* L21: opt-in APAS overlay (flag-gated, shown only with the extension installed). */}
          <SendPlanButton plan={plan} />
          <ViewOptions />
        </div>
      </div>
    </div>
  );
}
