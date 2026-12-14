"use client";

import { useId, useState } from "react";
import type { CourseDetails as Details } from "@/domain/course";
import { courseCode, formatCredits } from "@/domain/course";
import { limitedHistoryLabel, offeringHistory, offeringNote, seenSeasons } from "@/domain/health";
import { TWIN_CITIES_LIBED } from "@/domain/libed";
import { planTermLabel } from "@/domain/plan";
import { lockPhaseForSemesters, lockWording } from "@/domain/lockWording";
import { CATALOG_DATA_THROUGH, gopherGradesClassUrl } from "@/domain/dataSources";
import { cn } from "@/components/ui/cn";
import { buttonClasses, Button } from "@/components/ui/Button";
import { LockIcon } from "@/components/ui/icons";
import { useLibEd } from "@/features/libed/useLibEd";
import { planActions, usePlanStore } from "@/features/plan-editor/store";
import { LetterGradeChart, OtherGradeChart } from "./GradeCharts";

/**
 * Course preview card, redesigned by Hadi's Claude after the 2025 card (Hadi, 2026-10-27). First
 * version by Michael's Codex. Heading, compact grade charts, the v2 extras (Lib Ed, offering, lock),
 * prerequisites in plain view, and the description **last** (Hadi, 2026-10-27: prerequisites were too
 * hard to reach on hover).
 */
export function PreviewHeading({ course, className }: { course: Details; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="flex flex-wrap items-baseline gap-x-1.5 text-accent">
        <span className="text-[22px] leading-7 font-bold">{courseCode(course)}</span>
        <span className="text-label font-semibold">– {formatCredits(course.credits)} cr</span>
      </p>
      <h3 className="text-label leading-snug font-medium text-text-primary">{course.title}</h3>
    </div>
  );
}

/** Opens on hover or click, so it changes height: render it last in its card (see CourseDetails). */
function Description({ text, alwaysOpen }: { text: string; alwaysOpen: boolean }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const id = useId();
  const open = alwaysOpen || pinned || hovered;
  return (
    <section onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      {alwaysOpen ? (
        <h4 className="text-micro font-semibold tracking-wide text-text-secondary uppercase">Description</h4>
      ) : (
        <button
          type="button"
          aria-expanded={pinned}
          aria-controls={id}
          onClick={() => setPinned(!pinned)}
          className="flex items-center gap-1.5 rounded-row text-micro font-semibold tracking-wide text-text-secondary uppercase hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          Description
          <span aria-hidden className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")}>
            ▾
          </span>
          {!pinned && <span className="font-normal tracking-normal normal-case text-text-tertiary">· click to keep open</span>}
        </button>
      )}
      <div
        id={id}
        // Lets PreviewLayer reserve room for the opened text, so opening it never moves the panel.
        data-preview-grow={alwaysOpen ? undefined : ""}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <p className={cn("overflow-hidden pt-1 leading-relaxed text-text-secondary", alwaysOpen && "line-clamp-5")}>
          {text || "No description in the catalog."}
        </p>
      </div>
    </section>
  );
}

/** The catalog's prerequisite text, always visible (it used to sit in a collapsed section). */
function Prerequisites({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <section>
      <h4 className="text-micro font-semibold tracking-wide text-text-secondary uppercase">Prerequisites</h4>
      <p className="pt-1 text-micro leading-relaxed text-text-secondary">{text}</p>
    </section>
  );
}

/** Lib Ed chips (UMN catalog, as in B3) and the historical offering pattern. */
function Facts({ course }: { course: Details }) {
  const { codes } = useLibEd([course.id]);
  const libEds = TWIN_CITIES_LIBED.filter((d) => codes[course.id]?.includes(d.code));
  const offering = offeringHistory(course.termsOffered);
  const seasons = seenSeasons(offering);
  // L12: 1–2 recorded terms show the seasons seen, marked as a guess (dashed, "limited history").
  const limited = limitedHistoryLabel(offering);
  return (
    <ul className="flex flex-wrap gap-1.5 text-micro" aria-label="Course facts">
      {seasons.length > 0 && (
        <li
          title={offeringNote(offering)}
          className={cn("rounded-full border border-border px-2 py-0.5 text-text-secondary", limited && "border-dashed border-border-strong")}
        >
          Offered {seasons.map((s) => s[0].toUpperCase() + s.slice(1)).join(" · ")}
          {limited && (
            <>
              <span> · {limited}, a guess</span>
              <span className="sr-only">. {offeringNote(offering)}</span>
            </>
          )}
        </li>
      )}
      {libEds.map((d) => (
        <li key={d.code} className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">
          {d.label}
        </li>
      ))}
    </ul>
  );
}

/** Where this course sits in the plan, with the lock toggle (B11's "lock toggle in the preview"). */
function PlanStatus({ course }: { course: Details }) {
  const plan = usePlanStore((s) => s.plan);
  const terms = (plan?.semesters ?? []).filter((s) => s.courses.some((c) => c.id === course.id));
  if (terms.length === 0) return null;
  const locked = terms.every((s) => s.courses.find((c) => c.id === course.id)?.lock === "locked");
  // Wording follows the latest term the course is in: a course registered for next term is not "taken".
  const words = lockWording(lockPhaseForSemesters(terms, new Date()));
  return (
    <div className="flex flex-wrap items-center gap-2 text-micro">
      <span className="text-text-secondary">In your plan: {terms.map((s) => planTermLabel(plan, s.index)).join(", ")}</span>
      <Button
        variant={locked ? "primary" : "secondary"}
        size="sm"
        icon={<LockIcon size={14} />}
        aria-pressed={locked}
        onClick={() => terms.forEach((s) => planActions.setLock(s.index, course.id, locked ? "unlocked" : "locked"))}
        className="ml-auto"
      >
        {locked ? words.locked : words.lock}
      </Button>
    </div>
  );
}

/** Outside links: grades by professor live on GopherGrades, not inline (Hadi, 2026-12-14). */
function Links({ course }: { course: Details }) {
  const url = course.catalogUrl && /^https?:\/\//i.test(course.catalogUrl) ? course.catalogUrl : null;
  const link = buttonClasses({ variant: "secondary", size: "sm" });
  return (
    <div className="flex flex-col gap-1.5 border-t border-border pt-3">
      <div className="flex flex-wrap gap-2">
        <a href={gopherGradesClassUrl(course.dept, course.number)} target="_blank" rel="noopener noreferrer" aria-label={`${courseCode(course)} on Gopher Grades (opens in a new tab)`} className={link}>
          Gopher Grades ↗
        </a>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${courseCode(course)} in the UMN Catalog (opens in a new tab)`} className={link}>
            UMN Catalog ↗
          </a>
        )}
      </div>
      <p className="text-micro text-text-tertiary">Grade data runs through {CATALOG_DATA_THROUGH}.</p>
    </div>
  );
}

/**
 * `pinned`: the persistent card (charts under the heading, links, then the collapsible description,
 * which must stay at the very bottom: see the note in the JSX).
 * `hover`: the wide quick look (charts beside the heading, description open, no links).
 */
export function CourseDetails({ course, variant = "pinned" }: { course: Details; variant?: "pinned" | "hover" }) {
  const charts = (
    <div className="flex min-w-0 items-end gap-4">
      <LetterGradeChart grades={course.grades} className="flex-1" />
      <OtherGradeChart grades={course.grades} />
    </div>
  );
  if (variant === "hover")
    return (
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-start gap-5">
          <PreviewHeading course={course} className="w-2/5 shrink-0" />
          <div className="min-w-0 flex-1">{charts}</div>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-px flex-1 bg-border" />
          <p className="text-micro text-text-tertiary">Click the course to keep this open.</p>
        </div>
        <Facts course={course} />
        <Prerequisites text={course.prereqText} />
        <Description text={course.description} alwaysOpen />
      </div>
    );
  return (
    <div className="flex flex-col gap-3 px-5 pt-1 pb-4">
      {charts}
      <Facts course={course} />
      <PlanStatus course={course} />
      <Prerequisites text={course.prereqText} />
      <Links course={course} />
      {/*
        Keep the description LAST, below every button and link. It expands on hover, so anything
        placed under it would jump down while the pointer is over it (Hadi, 2026-12-14). Do not move
        controls below this line.
      */}
      <Description text={course.description} alwaysOpen={false} />
    </div>
  );
}
