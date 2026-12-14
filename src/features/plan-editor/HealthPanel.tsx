"use client";

import * as Popover from "@radix-ui/react-popover";
import { GRADUATION_CREDITS } from "@/domain/health";
import { planTermLabel, type Plan } from "@/domain/plan";
import { termLabel } from "@/domain/terms";
import { CATALOG_DATA_THROUGH } from "@/domain/dataSources";
import { cn } from "@/components/ui/cn";
import { AlertIcon, ChevronDownIcon } from "@/components/ui/icons";
import { usePreviewStore } from "@/features/preview/store";
import { useHealth } from "./useHealth";

/** Plan health in the header (B5 pacing + B6 health check): credits toward 120, finish term, and every issue. */
/** `open` / `onOpenChange` let the phone's More menu open the popup; without them it manages itself. */
export function HealthPanel({ plan, open, onOpenChange }: { plan: Plan; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const { issues, pace } = useHealth(plan);
  const openPreview = usePreviewStore((s) => s.openPreview);
  const warnings = issues.filter((i) => i.severity === "warning").length;

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        className={cn(
          "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 sm:min-w-[17rem] rounded-full border bg-surface px-3 text-[13px] whitespace-nowrap transition-colors motion-reduce:transition-none max-sm:max-w-full max-sm:whitespace-normal max-sm:text-left",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-[state=open]:bg-sunken",
          warnings ? "border-warning/60 text-warning hover:bg-warning-soft" : "border-border-strong text-text-secondary hover:border-accent hover:bg-accent-soft",
        )}
      >
        {issues.length > 0 && <AlertIcon size={14} className="shrink-0" />}
        <span>
          <span className="font-medium max-sm:sr-only">Plan check</span><span className="max-sm:hidden"> · </span><strong className="text-text-primary">{pace.credits}</strong>/{GRADUATION_CREDITS} cr
          {issues.length > 0 ? ` · ${issues.length} to check` : ""}
        </span>
        <ChevronDownIcon size={14} className="shrink-0" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={8} className="z-50 max-h-(--radix-popover-content-available-height) w-[min(24rem,calc(100vw-16px))] overflow-y-auto rounded-card border border-border bg-surface p-4 shadow-overlay">
          <h3 className="font-semibold">Plan check</h3>
          <p className="mt-1 text-text-secondary">
            {pace.credits} of {GRADUATION_CREDITS} credits planned
            {pace.finalTerm ? `, last courses in ${termLabel(pace.finalTerm)}` : ""}. {pace.enough ? `Meets the ${GRADUATION_CREDITS}-credit baseline (not a degree audit).` : `${pace.remaining} to go.`}
          </p>
          {issues.length === 0 ? (
            <p className="mt-3 text-success">Nothing to fix right now.</p>
          ) : (
            <ul className="mt-3 flex max-h-80 flex-col gap-2 overflow-auto">
              {issues.map((i, n) => (
                <li key={n} className="flex gap-2">
                  <AlertIcon size={14} className={cn("mt-0.5 shrink-0", i.severity === "warning" ? "text-warning" : "text-text-tertiary")} />
                  {i.courseId != null ? (
                    <button type="button" onClick={() => openPreview(i.courseId!)} className="text-left hover:text-accent">
                      {i.term && <span className="text-micro text-text-tertiary">{planTermLabel(plan, i.term)} · </span>}
                      {i.message}
                    </button>
                  ) : (
                    <span>{i.message}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-micro text-text-tertiary">Offering history comes from grade records through {CATALOG_DATA_THROUGH}. Check with your adviser.</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
