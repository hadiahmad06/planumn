"use client";

import { plural } from "@/domain/plural";
import { flushSync } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { AlertIcon, BrowserIcon, DotsIcon, HistoryIcon, DownloadIcon, SettingsIcon, ShareIcon } from "@/components/ui/icons";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { useCompactHeader } from "@/hooks/useCompactHeader";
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
import { useAudit } from "@/features/requirements/useAudit";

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
        "min-w-0 rounded-row bg-transparent leading-tight pointer-coarse:relative pointer-coarse:-my-[7px] pointer-coarse:py-[7px] [field-sizing:content] sm:max-w-[calc(100%-9rem)] sm:min-w-40 font-semibold outline-none placeholder:text-text-tertiary hover:bg-surface/60 focus:bg-surface",
        condensed ? "text-[18px] max-sm:flex-1" : "text-[24px] max-sm:w-full",
      )}
    />
  );
}

/**
 * Plan header (Hadi's Claude). Three tiers: the one primary action (Autofill), secondary actions (Share,
 * Export PDF), and a status cluster (progress, plan check, catalog updates, view) beside a muted line
 * under the title with the course count and save status. When the window is narrow (< 768px) or short (< 560px,
 * e.g. 200 % zoom) Export PDF and Catalog updates move into a "More" menu, which also holds Plan check, the
 * requirements count and View, so the schedule stays above the fold and nothing is out of reach.
 */
export function PlanHeader({ plan, banner }: { plan: Plan; banner?: ReactNode }) {
  const courseCount = plan.semesters.reduce((n, s) => n + s.courses.length, 0);
  const slotCount = plan.semesters.reduce((n, s) => n + (s.placeholders?.length ?? 0), 0);
  // Narrow or short: the More menu and the scrolling status row (see useCompactHeader).
  const compact = useCompactHeader();
  const exporter = useExportPlan();
  const [catalogRequest, setCatalogRequest] = useState(0);
  const [shareRequest, setShareRequest] = useState(0);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const inBrowser = isLocalPlanId(plan.id);
  const signedIn = useAuthStore((s) => Boolean(s.user));
  const { header, stuck, expandedH } = useStuckHeader();
  const pendingFocus = useRef<HTMLElement | null>(null);
  const openCheckOnClose = useRef(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const { met, total } = useAudit(plan);
  // Narrow or short windows: the chip row scrolls away, so the More menu brings the requirements count and View back into reach.
  // The row is scrolled to sit below the header's tallest height (+8), so it is clear whether the header ends
  // up condensed or expanded (scrollIntoView aimed at the condensed height, then the header grew over the row).
  // Focus is applied when the menu has finished closing (Menu's onCloseAutoFocus), not here, or Radix's
  // return-focus-to-trigger would win the race.
  const showStatus = (focusView: boolean, openCheck = false) => {
    openCheckOnClose.current = openCheck;
    const row = statusRef.current;
    const scroller = row?.closest("main");
    if (!row || !scroller) return;
    const view = [...row.querySelectorAll("button")].find((b) => b.textContent?.trim() === "View");
    pendingFocus.current = (focusView ? view : row.querySelector("button")) ?? null;
    const rowTop = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTo({ top: Math.max(0, rowTop - expandedH.current - 8) });
  };
  const focusPending = (e: Event) => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    // Plan check: its popup opens (and takes focus) once the menu has closed, anchored to the chip that was scrolled into reach.
    if (openCheckOnClose.current) {
      openCheckOnClose.current = false;
      e.preventDefault();
      setCheckOpen(true);
      return;
    }
    if (!target) return;
    e.preventDefault();
    target.focus({ preventScroll: true });
  };

  const statusRow = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {/* hit-area on every trigger here (Plan check, View, Catalog updates, APAS): their popovers are portalled, so this only reaches the triggers. */}
      <div className="flex flex-wrap items-center gap-2 max-md:pointer-coarse:gap-y-3 max-lg:max-w-full [&_button]:hit-area" role="group" aria-label="Plan status">
        <ProgressWidget plan={plan} />
        <HealthPanel plan={plan} open={checkOpen} onOpenChange={setCheckOpen} />
        {!compact && <CatalogUpdates />}
        {/* L21: opt-in APAS overlay (flag-gated, shown only with the extension installed). */}
        <SendPlanButton plan={plan} />
        <ViewOptions />
      </div>
    </div>
  );

  return (
    <>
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
          "sticky -top-4 z-20 [overflow-anchor:none] -mx-4 -mt-4 flex flex-col gap-3 bg-canvas px-4 md:-top-6 md:-mx-6 md:-mt-6 md:px-6",
          stuck ? "border-b border-border py-2 shadow-sm" : "pt-4 md:pt-6",
        )}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex min-w-[19rem] flex-1 flex-col gap-0.5 max-sm:min-w-0 max-sm:basis-full">
            <div className={cn("flex items-center gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-1 pointer-coarse:max-sm:gap-[7px]", stuck && "max-sm:flex-row max-sm:items-center")}>
              <EditableTitle title={plan.title} condensed={stuck} />
              {inBrowser && !(stuck && compact) && (
                // Neutral on purpose: being stored in the browser is a normal state, not an error.
                <InfoTip
                  content={`Only saved in this browser. Clearing browser data or using another browser or device won't have it. ${signedIn ? "Back it up to your account." : "Sign in to back it up."}`}
                  // Touch: the 44px tap area grows only downward (nothing interactive below; the 7px above belongs to the title), so the header stays as tall as before.
                  className="relative inline-flex shrink-0 items-center gap-1 border border-border bg-surface px-2 py-0.5 text-[12px] font-medium text-text-secondary pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-0 pointer-coarse:after:h-11 pointer-coarse:after:content-['']"
                >
                  <BrowserIcon size={13} />
                  In your browser
                </InfoTip>
              )}
            </div>
            <p className={cn("flex flex-wrap items-center gap-x-2 px-1 text-[13px] text-text-secondary [&>span:not([role=status])]:whitespace-nowrap", stuck && "sr-only")}>
              <span>
                {plural(courseCount, "course", "courses")}
                {slotCount > 0 && ` + ${plural(slotCount, "slot", "slots")}`}
              </span>
              <span aria-hidden>·</span>
              <SaveStatus />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 max-lg:max-w-full" role="group" aria-label="Plan actions">
            {/* B24: suggest courses for the remaining semesters (review first). */}
            <AutofillButton plan={plan} />
            {/* B15 editor action (Ishaan's Claude): guests and saved plans alike can share a snapshot. */}
            {/* Stuck and compact: no room for the button, so Share moves into More (the dialog stays mounted here). */}
            <SharePlanButton plan={plan} compact hideTrigger={stuck && compact} openRequest={shareRequest} />
            {compact ? (
              <>
                <Menu
                  onCloseAutoFocus={focusPending}
                  trigger={
                    <button ref={moreTrigger} type="button" aria-label="More plan actions" className={buttonClasses({ variant: "secondary", size: "sm", className: "px-3" })}>
                      <DotsIcon />
                    </button>
                  }
                >
                  {stuck && (
                    <MenuItem onSelect={() => setShareRequest((n) => n + 1)}>
                      <span className="flex items-center gap-2"><ShareIcon /> Share snapshot</span>
                    </MenuItem>
                  )}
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
                  <MenuItem onSelect={() => showStatus(false, true)}>
                    <span className="flex items-center gap-2"><AlertIcon /> Plan check</span>
                  </MenuItem>
                  {total > 0 && (
                    <MenuItem onSelect={() => showStatus(false)}>
                      <span className="flex items-center gap-2">{met}/{total} requirements met</span>
                    </MenuItem>
                  )}
                  <MenuItem onSelect={() => showStatus(true)}>
                    <span className="flex items-center gap-2"><SettingsIcon /> View options</span>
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
        {!compact && statusRow}
        {/* Desktop: the "only saved in your browser" banner folds away while stuck (it is back at the top); the title chip still says so. */}
        {!compact && <div className={cn("empty:hidden", stuck && "hidden")}>{banner}</div>}
      </div>
      {/* pointer-coarse:-mt-3: 8px more room for the 44px hit areas of the buttons above and the chips here, which would otherwise share the 4px between them. */}
      {compact && <div ref={statusRef} className="-mt-5 pointer-coarse:-mt-3">{statusRow}</div>}
      {compact && banner}
    </>
  );
}

/** Condense once scrolled past this; expand again only when back within EXPAND_BELOW (hysteresis, so it cannot flicker). */
const CONDENSE_ABOVE = 140;
const EXPAND_BELOW = 8;

/**
 * Whether the header is condensed ("stuck"), driven by the scroll position of its scroll area (`main`).
 *
 * Hadi's Claude, 2026-12-14: condensing shrinks the header, which would slide the schedule up by the height
 * difference. Instead of compensating by writing scrollTop (which cancels iOS momentum, programmatic
 * `scrollTo`/`scrollTop = scrollHeight` and smooth scrolls, and could clamp at 0), the condensed header gets a
 * bottom margin equal to the lost height, so the layout never changes and scrollTop is never written. The
 * only write is restoring scrollTop if the momentary un-margined layout clamped it (content barely taller
 * than the viewport). Consequences: the content moves exactly the scroll delta, the header never moves, and
 * the thresholds need no relation to the header's height change.
 *
 * Also publishes the header's current height as `--sticky-h` on the scroll area for scroll-padding-top, so focus
 * and scrollIntoView never leave a target under the header, and returns `expandedHeight` (the tallest the
 * header gets) so programmatic reveals can aim below it whichever state the header ends in.
 */
function useStuckHeader() {
  const header = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const stuckRef = useRef(false);
  const expandedH = useRef(0);
  const savedY = useRef(0);
  useEffect(() => {
    const scroller = header.current?.closest("main");
    if (!scroller) return;
    const onScroll = () => {
      const y = scroller.scrollTop;
      const next = stuckRef.current ? y >= EXPAND_BELOW : y > CONDENSE_ABOVE;
      if (next === stuckRef.current) return;
      savedY.current = y;
      // Scroll anchoring would "correct" scrollTop for the momentary layout change below; off for just this swap.
      scroller.style.overflowAnchor = "none";
      // flushSync: commit before this frame paints, so the swap is never seen.
      flushSync(() => setStuck(next));
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    stuckRef.current = stuck;
    const el = header.current;
    const scroller = el?.closest("main");
    if (!el || !scroller) return;
    el.style.marginBottom = "";
    const now = el.offsetHeight;
    if (!stuck) expandedH.current = now;
    else if (expandedH.current > now) el.style.marginBottom = `${expandedH.current - now}px`;
    scroller.style.setProperty("--sticky-h", `${now}px`);
    // Only when the momentary un-margined layout clamped it; never in the ordinary case.
    if (scroller.scrollTop < savedY.current - 0.5) scroller.scrollTop = savedY.current;
    scroller.style.overflowAnchor = "";
  }, [stuck]);
  useEffect(() => {
    const el = header.current;
    const scroller = el?.closest("main");
    if (!el || !scroller) return;
    const publish = () => {
      const h = el.offsetHeight;
      if (!stuckRef.current) expandedH.current = h;
      else el.style.marginBottom = expandedH.current > h ? `${expandedH.current - h}px` : "";
      scroller.style.setProperty("--sticky-h", `${h}px`);
    };
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      scroller.style.removeProperty("--sticky-h");
    };
  }, []);
  return { header, stuck, expandedH };
}
