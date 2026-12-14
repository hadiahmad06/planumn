"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { BrowserIcon, DotsIcon, HistoryIcon, DownloadIcon } from "@/components/ui/icons";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { useIsMobile } from "@/hooks/useIsMobile";
import { CatalogUpdates } from "@/features/catalog-changes/CatalogUpdates";
import { ExportPlanButton, ExportStatus, useExportPlan } from "@/features/export/ExportPlanButton";
import type { Plan } from "@/domain/plan";
import { SaveStatus } from "@/features/plans/SaveStatus";
import { useAuthStore } from "@/features/auth/useAuth";
import { isLocalPlanId } from "@/features/plans/localRepository";
import { downloadPlanFile } from "@/features/plans/planFile";
import { InfoTip } from "@/components/ui/InfoTip";
import { Button } from "@/components/ui/Button";
import { SharePlanButton } from "@/features/sharing/SharePlanButton";
import { AutofillButton } from "./AutofillButton";
import { ProgressWidget } from "@/features/requirements/ProgressWidget";
import { planActions } from "./store";
import { SendPlanButton } from "@/features/apas/SendPlanButton";
import { HealthPanel } from "./HealthPanel";
import { ViewOptions } from "./ViewOptions";
import { cn } from "@/components/ui/cn";

/** Inline-editable plan title (A7). Commits on blur or Enter; Escape reverts. */
function EditableTitle({ title, condensed }: { title: string; condensed?: boolean }) {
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
      className={cn(
        "min-w-0 rounded-row bg-transparent leading-tight [field-sizing:content] sm:max-w-[calc(100%-9rem)] sm:min-w-40 font-semibold outline-none placeholder:text-text-tertiary hover:bg-surface/60 focus:bg-surface",
        condensed ? "text-[18px] max-sm:flex-1" : "text-[24px] max-sm:w-full",
      )}
    />
  );
}

/**
 * Plan header (Hadi's Claude). Three tiers: the one primary action (Autofill), secondary actions (Share,
 * Export PDF), and a status cluster (progress, plan check, catalog updates, view) beside a muted line
 * under the title with the course count and save status. Below 768px Export PDF and Catalog updates
 * move into a "More" menu so the schedule stays above the fold.
 */
export function PlanHeader({ plan, banner }: { plan: Plan; banner?: ReactNode }) {
  const courseCount = plan.semesters.reduce((n, s) => n + s.courses.length, 0);
  const slotCount = plan.semesters.reduce((n, s) => n + (s.placeholders?.length ?? 0), 0);
  const mobile = useIsMobile();
  const exporter = useExportPlan();
  const [catalogRequest, setCatalogRequest] = useState(0);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const inBrowser = isLocalPlanId(plan.id);
  const signedIn = useAuthStore((s) => Boolean(s.user));
  const { sentinel, header, stuck } = useStuckHeader();

  const statusRow = (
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
  );

  return (
    <>
      {/* Zero-size marker near the top of the scroll area: once it scrolls out of view the header is "stuck". */}
      <span ref={sentinel} aria-hidden className="pointer-events-none absolute top-16 left-0 size-px" />
      {/*
        Sticky block (Hadi's Claude, 2026-12-14): stays under the TopBar while the schedule scrolls. Negative margins
        pull its opaque background over the scroll area's padding, so cards never show above or beside it. Below md
        only the title row is sticky, so the schedule keeps its room. z-20: above cards, below menus (z-50) and the
        TopBar (z-30); the drag overlay is portalled above everything.
      */}
      <div
        ref={header}
        data-plan-header
        data-stuck={stuck || undefined}
        className={cn(
          "sticky -top-4 z-20 -mx-4 -mt-4 flex flex-col gap-3 bg-canvas px-4 md:-top-6 md:-mx-6 md:-mt-6 md:px-6",
          stuck ? "border-b border-border py-2 shadow-sm" : "pt-4 md:pt-6",
        )}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex min-w-[19rem] flex-1 flex-col gap-0.5 max-sm:min-w-0 max-sm:basis-full">
            <div className={cn("flex items-center gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-1", stuck && "max-sm:flex-row max-sm:items-center")}>
              <EditableTitle title={plan.title} condensed={stuck} />
              {inBrowser && !(stuck && mobile) && (
                // Neutral on purpose: being stored in the browser is a normal state, not an error.
                <InfoTip
                  content={`Only saved in this browser. Clearing browser data or using another browser or device won't have it. ${signedIn ? "Back it up to your account." : "Sign in to back it up."}`}
                  className="inline-flex shrink-0 items-center gap-1 border border-border bg-surface px-2 py-0.5 text-[12px] font-medium text-text-secondary"
                >
                  <BrowserIcon size={13} />
                  In your browser
                </InfoTip>
              )}
            </div>
            <p className={cn("flex flex-wrap items-center gap-x-2 px-1 text-[13px] text-text-secondary [&>span:not([role=status])]:whitespace-nowrap", stuck && "sr-only")}>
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
            {!(stuck && mobile) && <SharePlanButton plan={plan} compact />}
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
                  {inBrowser && (
                    <MenuItem onSelect={() => downloadPlanFile(plan)}>
                      <span className="flex items-center gap-2"><DownloadIcon /> Download plan file</span>
                    </MenuItem>
                  )}
                  <MenuItem onSelect={() => setCatalogRequest((n) => n + 1)}>
                    <span className="flex items-center gap-2"><HistoryIcon /> Catalog updates</span>
                  </MenuItem>
                </Menu>
                <CatalogUpdates hideTrigger openRequest={catalogRequest} returnFocusTo={moreTrigger} />
              </>
            ) : (
              <>
                <ExportPlanButton exporter={exporter} />
                {inBrowser && (
                  <Button variant="secondary" size="sm" icon={<DownloadIcon />} onClick={() => downloadPlanFile(plan)}>
                    Download plan file
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
        <ExportStatus exporter={exporter} />
        {!mobile && statusRow}
        {/* Desktop: the "only saved in your browser" banner folds away while stuck (it is back at the top); the title chip still says so. */}
        {!mobile && <div className={cn("empty:hidden", stuck && "hidden")}>{banner}</div>}
      </div>
      {mobile && <div className="-mt-5">{statusRow}</div>}
      {mobile && banner}
    </>
  );
}

/**
 * Whether the header is stuck, i.e. the page has scrolled past the top. A sentinel plus IntersectionObserver
 * (no scroll listener); also publishes the header's height as `--sticky-h` on the scroll area, which feeds its
 * scroll-padding-top so focus and scrollIntoView never leave a target under the header.
 */
function useStuckHeader() {
  const sentinel = useRef<HTMLSpanElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const el = header.current;
    const scroller = el?.closest("main");
    if (!el || !scroller) return;
    const publish = () => scroller.style.setProperty("--sticky-h", `${el.offsetHeight + 8}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      scroller.style.removeProperty("--sticky-h");
    };
  }, []);
  return { sentinel, header, stuck };
}
