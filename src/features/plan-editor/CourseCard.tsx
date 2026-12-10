"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { courseCode, formatCredits, type CourseSummary } from "@/domain/course";
import type { PlannedCourse } from "@/domain/plan";
import type { TermCode } from "@/domain/terms";
import { cn } from "@/components/ui/cn";
import { InfoTip } from "@/components/ui/InfoTip";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { ActionMenu } from "@/components/ui/Menu";
import { useIsMobile } from "@/hooks/useIsMobile";
import { courseActions } from "./courseActions";
import { AlertIcon, CloseIcon, LockIcon } from "@/components/ui/icons";
import type { HealthIssue } from "@/domain/health";
import { useCourseCache, useCourseInfo } from "@/features/catalog/courseCache";
import { useIsElective } from "@/features/requirements/useElective";
import { usePreviewStore } from "@/features/preview/store";
import { stripeColor } from "./courseColor";
import { plannedId, type DragData } from "./dnd";
import { useDisplaySettings, type ColorKey } from "./displaySettings";
import { hoverCourse, planActions, usePlanStore } from "./store";
import { moveFullLabel, moveTargets, moveTo } from "./moveCourse";

/** Card height grows with credits so a semester's load is visible at a glance (2026 redesign). */
export function cardHeight(course: CourseSummary | undefined) {
  return Math.max(44, (course?.credits.max ?? 3) * 12 + 8);
}


const NO_PROGRAMS: string[] = [];

const issuesTone = (issues: HealthIssue[]) => (issues.some((i) => i.severity === "warning") ? "text-warning" : "text-text-tertiary");
const ELECTIVE_CHIP = "shrink-0 rounded-full border border-border px-1.5 text-[10px] leading-4 text-text-tertiary";
const ELECTIVE_TEXT = "Elective: counts toward none of your programs' requirements";

/**
 * The card's ⚠ and Elective tips (L16). Buttons can't nest, so they are not in the card's own button:
 * this overlay is its sibling, laid out like the face's first row (invisible copies of the code and lock
 * keep the tips exactly over the visible icon and chip) with the card's text colour made transparent.
 */
function CourseCardTips({ course, lock, issues, elective }: { course: CourseSummary | undefined; lock?: PlannedCourse["lock"]; issues?: HealthIssue[]; elective?: boolean }) {
  const hasIssues = Boolean(issues && issues.length > 0);
  if (!hasIssues && !elective) return null;
  const hit = "relative before:absolute before:-inset-2 before:content-['']"; // >= 24px target around a 12px icon
  return (
    <div className="pointer-events-none absolute inset-0 flex pl-1">
      <div className="flex min-w-0 flex-1 flex-col justify-center px-2.5 py-1">
        <div className="flex items-center gap-1.5">
          <span className="invisible shrink-0 font-semibold whitespace-nowrap" aria-hidden>
            {course ? courseCode(course) : "…"}
          </span>
          {lock === "locked" && <LockIcon className="invisible shrink-0" size={12} aria-hidden />}
          {hasIssues && (
            <span className="pointer-events-auto shrink-0">
              <InfoTip content={issues!.map((i) => i.message).join("\n")} className="-m-1.5 inline-flex size-6 items-center justify-center text-transparent">
                <AlertIcon size={12} aria-hidden />
              </InfoTip>
            </span>
          )}
          {elective && (
            <span className="pointer-events-auto shrink-0">
              <InfoTip content={ELECTIVE_TEXT} className={cn(hit, ELECTIVE_CHIP, "border-transparent text-transparent")}>
                Elective
              </InfoTip>
            </span>
          )}
        </div>
        {course && cardHeight(course) >= 52 && <span className="invisible text-micro">.</span>}
      </div>
    </div>
  );
}

export function CourseCardFace({
  course,
  lock,
  dragging,
  issues,
  elective,
  colorKey: colorKeyProp,
}: {
  course: CourseSummary | undefined;
  lock?: PlannedCourse["lock"];
  dragging?: boolean;
  /** Overrides the saved display setting (the home page preview must not depend on this browser's settings). */
  colorKey?: ColorKey;
  issues?: HealthIssue[];
  /** B11: counts toward none of the plan's program requirements. */
  elective?: boolean;
}) {
  const savedColorKey = useDisplaySettings((s) => s.colorKey);
  const colorKey = colorKeyProp ?? savedColorKey;
  return (
    <div
      className={cn(
        "relative flex overflow-hidden rounded-card border border-border bg-surface text-left shadow-card",
        dragging && "shadow-overlay ring-2 ring-accent/30",
      )}
      style={{ height: cardHeight(course) }}
    >
      <span className="w-1 shrink-0" style={{ background: stripeColor(course, colorKey) }} />
      <div className="flex min-w-0 flex-1 flex-col justify-center px-2.5 py-1">
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 font-semibold whitespace-nowrap">{course ? courseCode(course) : "…"}</span>
          {lock === "locked" && <LockIcon className="shrink-0 text-text-tertiary" size={12} aria-label="Locked" />}
          {issues && issues.length > 0 && (
            <span className={cn("shrink-0", issuesTone(issues))}>
              <AlertIcon size={12} aria-hidden />
            </span>
          )}
          {elective && <span className={ELECTIVE_CHIP}>Elective</span>}
          <span className="ml-auto min-w-0 truncate text-micro text-text-secondary">{course ? `${formatCredits(course.credits)} cr` : ""}</span>
        </div>
        {course && cardHeight(course) >= 52 && <span className="truncate text-micro text-text-secondary">{course.title}</span>}
      </div>
    </div>
  );
}

export function CourseCard({ term, index, planned, issues, sortableId }: { sortableId?: string; term: TermCode; index: number; planned: PlannedCourse; issues?: HealthIssue[] }) {
  const course = useCourseInfo(planned.id);
  const programs = usePlanStore((s) => s.plan?.programs ?? NO_PROGRAMS);
  const elective = useIsElective(planned.id, programs);
  const openPreview = usePreviewStore((s) => s.openPreview);
  const mobile = useIsMobile();
  const locked = planned.lock === "locked";
  const data: DragData = { type: "planned", term, index, courseId: planned.id };
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sortableId ?? plannedId(term, planned.id),
    data,
    // Mobile uses the tap menu instead of touch-drag (2026 redesign decision).
    disabled: locked || mobile,
  });
  const hiddenSeasons = useDisplaySettings((s) => s.hiddenSeasons);
  const actions = courseActions(term, planned, course, hiddenSeasons);
  // Label-in-name (WCAG 2.5.3): starts with the visible text, in visible order (code, Elective, credits, title).
  const label = course
    ? `${courseCode(course)}${elective ? ", Elective" : ""}, ${formatCredits(course.credits)} cr, ${course.title}${issues && issues.length > 0 ? `. Warning: ${issues.map((i) => i.message).join("; ")}` : ""}`
    : "Course";
  const code = course ? courseCode(course) : "Course";
  // Re-render when the plan or this course's details change, so the arrows' targets stay current.
  usePlanStore((s) => s.plan);
  useCourseCache((s) => s.courses[planned.id]);
  const targets = locked ? { earlier: null, later: null } : moveTargets(term, planned.id, hiddenSeasons);
  const face = <CourseCardFace course={course} lock={planned.lock} issues={issues} elective={elective} />;

  if (mobile) {
    return (
      <li className="relative list-none">
        <ActionMenu
          actions={actions}
          trigger={
            <button type="button" aria-label={label} className="block w-full rounded-card">
              {face}
            </button>
          }
        />
        <CourseCardTips course={course} lock={planned.lock} issues={issues} elective={elective} />
      </li>
    );
  }

  return (
    <ContextMenu actions={actions}>
      <li
        ref={setNodeRef}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn("group relative list-none", isDragging && "opacity-40")}
        onMouseEnter={() => hoverCourse(planned.id)}
        onMouseLeave={() => hoverCourse(null)}
      >
        <button
          type="button"
          {...attributes}
          {...listeners}
          onClick={(e) => {
            // The click a keyboard drag-start (Shift+Space) leaves behind on key-up is not an open request.
            if (e.detail === 0 && e.shiftKey) return;
            openPreview(planned.id);
          }}
          onKeyDown={(e) => {
            // Alt+←/→: the keyboard version of the ‹ › arrows.
            if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
              e.preventDefault();
              const target = e.key === "ArrowLeft" ? targets.earlier : targets.later;
              if (target) moveTo(term, planned.id, target, code);
              return;
            }
            // Enter and Space open the preview (native button click). A keyboard drag starts on Shift+Space only (#140).
            if (e.shiftKey && e.code === "Space") listeners?.onKeyDown?.(e);
            if ((e.key === "Delete" || e.key === "Backspace") && !locked) planActions.removeCourse(term, planned.id);
          }}
          data-course-card={`${term}:${planned.id}`}
          aria-keyshortcuts={locked ? undefined : "Alt+ArrowLeft Alt+ArrowRight Shift+Space"}
          aria-label={label}
          className={cn("block w-full rounded-card focus-visible:outline-2 focus-visible:outline-accent", locked ? "cursor-pointer" : "cursor-grab")}
        >
          {face}
        </button>
        <CourseCardTips course={course} lock={planned.lock} issues={issues} elective={elective} />
        {!locked && (
          // ‹ › snap to the previous / next term the course is offered in (Hadi, 2026-10-27).
          <span className="absolute -bottom-2.5 left-1/2 z-10 hidden -translate-x-1/2 overflow-hidden rounded-full border border-border bg-surface shadow-card group-focus-within:flex group-hover:flex [@media(hover:none)]:flex">
            {(["earlier", "later"] as const).map((dir) => {
              const target = targets[dir];
              return (
                <button
                  key={dir}
                  type="button"
                  disabled={!target}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => target && moveTo(term, planned.id, target, code)}
                  aria-label={`${code}: ${moveFullLabel(dir, target)}`}
                  title={moveFullLabel(dir, target)}
                  className="flex h-6 min-w-6 items-center justify-center px-1 text-micro text-text-secondary hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-secondary"
                >
                  {dir === "earlier" ? "‹" : "›"}
                </button>
              );
            })}
          </span>
        )}
        {!locked && (
          <button
            type="button"
            onClick={() => planActions.removeCourse(term, planned.id)}
            aria-label="Remove course"
            className="absolute -top-2 -right-2 hidden h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-text-secondary shadow-card group-focus-within:flex group-hover:flex [@media(hover:none)]:flex hover:text-danger"
          >
            <CloseIcon size={12} />
          </button>
        )}
      </li>
    </ContextMenu>
  );
}
