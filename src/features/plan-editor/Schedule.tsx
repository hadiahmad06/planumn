"use client";

import { plural } from "@/domain/plural";
import { useState } from "react";
import { formatCredits } from "@/domain/course";
import { groupByYear, missingTermsInYear, type YearGroup } from "@/domain/planOps";
import type { Plan } from "@/domain/plan";
import type { HealthIssue } from "@/domain/health";
import { currentTerm } from "@/domain/health";
import { academicYearLabel, seasonOf, termLabel, toTermCode, type Season } from "@/domain/terms";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cn } from "@/components/ui/cn";
import { ChevronDownIcon, DotsIcon, PlusIcon } from "@/components/ui/icons";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { useCreditTotal } from "@/features/catalog/courseCache";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useDisplaySettings } from "./displaySettings";
import { earlierYearsText, splitPastYears } from "./pastYears";
import { useHealth } from "./useHealth";
import { SemesterColumn } from "./SemesterColumn";
import { planActions } from "./store";

const SEASONS: Season[] = ["fall", "spring", "summer"];

function termOf(startYear: number, season: Season) {
  return toTermCode({ year: season === "fall" ? startYear : startYear + 1, season });
}

function AddSemesterSlot({ term }: { term: string }) {
  return (
    <button
      type="button"
      onClick={() => planActions.addSemester(term)}
      className="flex min-h-40 items-center justify-center gap-1 rounded-card border border-dashed border-border-strong/60 text-micro text-text-tertiary hover:border-accent hover:text-accent"
    >
      <PlusIcon size={12} /> {termLabel(term)}
    </button>
  );
}

function YearMenu({ group, plan, seasons }: { group: YearGroup; plan: Plan; seasons: Season[] }) {
  const [confirming, setConfirming] = useState(false);
  const missing = missingTermsInYear(plan, group.startYear).filter((t) => seasons.includes(seasonOf(t)));
  const courseCount = group.semesters.reduce((n, s) => n + s.courses.length, 0);
  const label = academicYearLabel(group.startYear);
  return (
    <>
      <Menu
        align="start"
        trigger={
          <button type="button" aria-label={`${label} options`} className="hit-area flex h-6 w-6 items-center justify-center rounded-row text-text-tertiary hover:bg-surface hover:text-text-primary">
            <DotsIcon />
          </button>
        }
      >
        {missing.map((t) => (
          <MenuItem key={t} onSelect={() => planActions.addSemester(t)}>
            Add {termLabel(t)}
          </MenuItem>
        ))}
        <MenuItem danger onSelect={() => (courseCount ? setConfirming(true) : planActions.removeYear(group.startYear))}>
          Remove {label}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Remove ${label}?`}
        description={`All ${group.semesters.length} semesters and their ${plural(courseCount, "course")} will be removed from the plan.`}
        confirmLabel="Remove year"
        onConfirm={() => planActions.removeYear(group.startYear)}
      />
    </>
  );
}

/** Default layout: one row per academic year; each row collapses to a summary (A30). */
function YearRow({ group, plan, seasons, issues, columns }: { group: YearGroup; plan: Plan; seasons: Season[]; issues: Map<string, HealthIssue[]>; columns: number }) {
  const collapsed = useDisplaySettings((s) => s.collapsedYears.includes(group.startYear));
  const toggleYear = useDisplaySettings((s) => s.toggleYear);
  const ids = group.semesters.flatMap((s) => s.courses.map((c) => c.id));
  const credits = useCreditTotal(ids);
  const label = academicYearLabel(group.startYear);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => toggleYear(group.startYear)}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${label}`}
          title={`${collapsed ? "Expand" : "Collapse"} ${label}`}
          className="hit-area group/year flex items-center gap-1.5 rounded-row font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span aria-hidden className="flex size-6 items-center justify-center rounded-full border border-border-strong bg-surface text-text-secondary group-hover/year:border-accent group-hover/year:text-accent">
            <ChevronDownIcon size={14} className={cn("transition-transform motion-reduce:transition-none", collapsed && "-rotate-90")} />
          </span>
          {label}
        </button>
        <span className="text-micro text-text-tertiary">
          {plural(ids.length, "course", "courses")} · {formatCredits(credits)} cr
        </span>
        <YearMenu group={group} plan={plan} seasons={seasons} />
      </div>
      {!collapsed && (
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {seasons.map((season) => {
            const semester = group.semesters.find((s) => seasonOf(s.index) === season);
            if (semester) return <SemesterColumn key={semester.index} semester={semester} issues={issues} />;
            return <AddSemesterSlot key={season} term={termOf(group.startYear, season)} />;
          })}
        </div>
      )}
    </div>
  );
}

/** Transposed layout: one row per season, academic years across (A30, 2025 "transpose"). */
function SeasonGrid({ plan, years, seasons, issues }: { plan: Plan; years: YearGroup[]; seasons: Season[]; issues: Map<string, HealthIssue[]> }) {
  return (
    // `relative`: this scroller must be the containing block of everything absolutely positioned inside it (the
    // sr-only text of every workload tip, say). Otherwise that text is placed against <main> and widens it (#223, #242).
    // Keyboard focus moves the scroller sideways to the focused control (the browser's own scroll leaves it half cut
    // off). Only for keyboard focus (:focus-visible), so a click never shifts the grid under the pointer, and only for
    // elements really inside the scroller: React focus events bubble out of portals (context menus, popovers).
    <div
      className="relative scroll-px-3 overflow-x-auto pb-2"
      onFocus={(e) => {
        const t = e.target;
        if (!e.currentTarget.contains(t) || !t.matches(":focus-visible")) return;
        t.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
      }}
    >
      <div className="grid gap-3" style={{ gridTemplateColumns: `5rem repeat(${years.length}, minmax(13rem, 1fr))` }}>
        <span />
        {years.map((g) => (
          <div key={g.startYear} className="flex items-center gap-1.5 font-semibold">
            {academicYearLabel(g.startYear)}
            <YearMenu group={g} plan={plan} seasons={seasons} />
          </div>
        ))}
        {seasons.map((season) => (
          <div key={season} className="contents">
            <span className="pt-2 text-body font-semibold tracking-wide text-text-primary uppercase">{season}</span>
            {years.map((g) => {
              const semester = g.semesters.find((s) => seasonOf(s.index) === season);
              return semester ? (
                <SemesterColumn key={semester.index} semester={semester} issues={issues} />
              ) : (
                <AddSemesterSlot key={`${g.startYear}-${season}`} term={termOf(g.startYear, season)} />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Schedule({ plan }: { plan: Plan }) {
  const hidden = useDisplaySettings((s) => s.hiddenSeasons);
  const layout = useDisplaySettings((s) => s.layout);
  const mobile = useIsMobile();
  const seasons = SEASONS.filter((s) => !hidden.includes(s));
  // B18: the prior-credit bucket gets its own panel, not a column in the year grid.
  const prior = plan.semesters.find((s) => s.kind === "prior");
  const allYears = groupByYear(plan.semesters.filter((s) => s.kind !== "prior"));
  const issues = useHealth(plan).byCourse;
  const hidePast = useDisplaySettings((s) => s.hidePastYears);
  const setHidePast = useDisplaySettings((s) => s.setHidePastYears);
  const collapsedYears = useDisplaySettings((s) => s.collapsedYears);
  const setCollapsedYears = useDisplaySettings((s) => s.setCollapsedYears);
  const { visible, hiddenCount } = splitPastYears(allYears, currentTerm(new Date()), hidePast);
  const years = visible;
  const allCollapsed = visible.length > 0 && visible.every((g) => collapsedYears.includes(g.startYear));

  return (
    <div className="flex flex-col gap-6">
      {/* Heading level 2 for the schedule, so the outline is the page h1, this h2, then the h3 of each term (and of prior credit). */}
      <h2 className="sr-only">Schedule</h2>
      {prior ? (
        <SemesterColumn semester={prior} issues={issues} />
      ) : null}
      {/* Schedule toolbar: things you add around the grid (were small grey text links). */}
      {/* pointer-coarse:gap-y-3: the buttons' 44px hit areas need 12px between wrapped rows, or they overlap. */}
      <div className="-mt-3 -ml-3.5 flex flex-wrap gap-1 pointer-coarse:gap-y-3">
        {!prior && (
          <Button variant="ghost" size="sm" icon={<PlusIcon />} className="text-accent!" onClick={planActions.addPriorCredit}>
            Add AP, IB or transfer credit
          </Button>
        )}
        <Button variant="ghost" size="sm" icon={<PlusIcon />} className="text-accent!" onClick={planActions.addYearAtStart}>
          Add earlier year
        </Button>
        {layout === "years" || mobile ? (
          <Button
            variant="ghost"
            size="sm"
            icon={<ChevronDownIcon className={cn(!allCollapsed && "rotate-180")} />}
            className="text-accent!"
            onClick={() => setCollapsedYears(allCollapsed ? [] : visible.map((g) => g.startYear))}
          >
            {allCollapsed ? "Expand all years" : "Collapse all years"}
          </Button>
        ) : null}
      </div>
      {hiddenCount > 0 && (
        <div className="flex items-center gap-2 rounded-card border border-dashed border-border-strong/70 px-3 py-2 text-micro text-text-secondary">
          <span>{earlierYearsText(hiddenCount)}</span>
          <span aria-hidden>·</span>
          <button type="button" onClick={() => setHidePast(false)} className="hit-area rounded-row font-semibold text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">
            Show
          </button>
        </div>
      )}
      {layout === "seasons" && !mobile ? (
        <SeasonGrid plan={plan} years={years} seasons={seasons} issues={issues} />
      ) : (
        years.map((g) => <YearRow key={g.startYear} group={g} plan={plan} seasons={seasons} issues={issues} columns={mobile ? 1 : seasons.length} />)
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" icon={<PlusIcon />} onClick={planActions.addYearAtEnd}>
          Add year
        </Button>
        <Button variant="secondary" icon={<PlusIcon />} onClick={() => planActions.addNextSemester(hidden)} className="border-2 font-semibold">
          Add next semester
        </Button>
      </div>
    </div>
  );
}
