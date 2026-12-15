"use client";

import { useCallback, useEffect, useRef } from "react";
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
import { lockPhase, lockWording } from "@/domain/lockWording";
import { courseActions } from "./courseActions";
import { AlertIcon, CloseIcon, InfoIcon, LockIcon } from "@/components/ui/icons";
import type { HealthIssue } from "@/domain/health";
import { useCourseCache, useCourseInfo } from "@/features/catalog/courseCache";
import { useIsElective } from "@/features/requirements/useElective";
import { usePreviewStore } from "@/features/preview/store";
import { arrowsBelowClass, CourseCardView, COMPACT, ELECTIVE_CHIP, NARROW, cardHeight, type CourseCardViewProps } from "./CourseCardView";
import { plannedId, type DragData } from "./dnd";
import { useDisplaySettings, type ColorKey } from "./displaySettings";
import { hoverCourse, planActions, usePlanStore } from "./store";
import { moveFullLabel, moveTargets, moveTo } from "./moveCourse";
import { TOUCH_HIT_ARROW, TOUCH_HIT_END } from "./touchHit";

const NO_PROGRAMS: string[] = [];

/**
 * On touch the info button's 44px tap zone reaches 48px into the card (it ends 4px short of the edge). So the face button's own box stops 48px short of
 * the card's right edge there (only where the info button shows: same container widths as `NARROW.infoShown`), and the
 * painted face is drawn 48px wider than the button, still inside it, so it looks the same and a tap on the strip takes
 * the face. No control's box is then covered by the info button's zone (UI audit leftovers, Hadi's Claude, 2026-12-15).
 */
const faceBox = (elective: boolean | undefined, compact: boolean | undefined) => ({
  button: compact ? "pointer-coarse:w-[calc(100%-48px)]" : elective ? "pointer-coarse:@min-[250px]:w-[calc(100%-48px)]" : "pointer-coarse:@min-[180px]:w-[calc(100%-48px)]",
  paint: compact ? "pointer-coarse:w-[calc(100%+48px)]" : elective ? "pointer-coarse:@min-[250px]:w-[calc(100%+48px)]" : "pointer-coarse:@min-[180px]:w-[calc(100%+48px)]",
});

/**
 * Always-visible "course details" button (Hadi, 2026-12-10: course info must not hide behind a click on the card
 * body). A sibling of the card's own button, in the top right corner the face leaves free (`reserveEnd`).
 */
function CourseInfoButton({ code, elective, dragging, compact, onOpen }: { code: string; elective?: boolean; dragging: boolean; compact?: boolean; onOpen: () => void }) {
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  // The click that ends a press follows its pointerup in the same task, so the press is only cleared a tick later.
  const clearSoon = useCallback(() => {
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      press.current = null;
    }, 0);
  }, []);
  // A drag that began on this button (dnd-kit captures the pointer, so pointermove never reaches it) is not a click.
  useEffect(() => {
    if (dragging && press.current) press.current.moved = true;
    if (!dragging) clearSoon();
  }, [dragging, clearSoon]);
  useEffect(
    () => () => {
      stopListening.current?.();
      if (timer.current != null) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (timer.current != null) clearTimeout(timer.current);
        timer.current = null;
        press.current = { x: e.clientX, y: e.clientY, moved: false };
        // The release may land elsewhere (or never reach the button): end the press from the window.
        stopListening.current?.();
        const track = (m: PointerEvent) => {
          const p = press.current;
          if (p && Math.hypot(m.clientX - p.x, m.clientY - p.y) > 5) p.moved = true;
        };
        const end = () => {
          stopListening.current?.();
          clearSoon();
        };
        window.addEventListener("pointermove", track, true);
        window.addEventListener("pointerup", end, true);
        window.addEventListener("pointercancel", end, true);
        stopListening.current = () => {
          window.removeEventListener("pointermove", track, true);
          window.removeEventListener("pointerup", end, true);
          window.removeEventListener("pointercancel", end, true);
          stopListening.current = null;
        };
      }}
      onBlur={() => {
        press.current = null;
      }}
      onClick={(e) => {
        // Only a real click opens the preview: a press that travelled (a drag attempt) does not.
        // Keyboard and screen-reader activation (detail 0) has no pointer press and always opens.
        const moved = e.detail > 0 && press.current?.moved;
        press.current = null;
        if (!moved) onOpen();
      }}
      aria-label={`Course details for ${code}`}
      title="Course details"
      className={cn(TOUCH_HIT_END, "absolute top-1/2 pointer-coarse:top-[calc(50%+4px)] right-1.5 z-10 size-6 -translate-y-1/2 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none", (compact ? COMPACT : NARROW).infoShown(elective))}
    >
      <InfoIcon size={16} />
    </button>
  );
}

// Touch geometry (Hadi's Claude, 2026-12-15): on a 44px card the info button's circle and the Remove x's circle overlapped, and the info
// button's 44px zone sat over the x, so those taps opened the preview. On touch the info button sits 4px lower and the x 6px further out
// (z-[11]: just above the info button's z-10 zone, still under the sticky header and menus), which leaves 24px between their centres: neither visible box is covered by the other's hit area.
const ELECTIVE_TEXT = "Elective: counts toward none of your programs' requirements";

/**
 * The card's ⚠ and Elective tips (L16). Buttons can't nest, so they are not in the card's own button:
 * this overlay is its sibling, laid out like the face's first row (invisible copies of the code and lock
 * keep the tips exactly over the visible icon and chip) with the card's text colour made transparent.
 */
function CourseCardTips({ course, lock, issues, elective, compact, arrowsBelow }: { course: CourseSummary | undefined; lock?: PlannedCourse["lock"]; issues?: HealthIssue[]; elective?: boolean; compact?: boolean; arrowsBelow?: boolean }) {
  const narrow: typeof COMPACT = compact ? COMPACT : NARROW;
  const hasIssues = Boolean(issues && issues.length > 0);
  if (!hasIssues && !elective) return null;
  const hit = "relative before:absolute before:-inset-2 before:content-['']"; // >= 24px target around a 12px icon
  return (
    <div className="pointer-events-none absolute inset-0 flex pl-1">
      <div className={cn("flex min-w-0 flex-1 flex-col justify-center py-1 pl-2.5", narrow.reserve(elective), narrow.tightY(elective), arrowsBelow && arrowsBelowClass(compact))}>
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
            <span className="pointer-events-auto flex min-w-0 shrink">
              <InfoTip content={ELECTIVE_TEXT} className={cn(hit, ELECTIVE_CHIP, "min-w-0 shrink truncate border-transparent text-transparent")}>
                Elective
              </InfoTip>
            </span>
          )}
          {course && <span className={cn("invisible ml-auto shrink-0 whitespace-nowrap text-micro", narrow.creditsRow1(elective))}>{formatCredits(course.credits)} cr</span>}
        </div>
        {course && ((compact ? 52 : cardHeight(course)) >= 52 ? <span className="invisible text-micro">.</span> : <span className={cn("invisible text-micro", narrow.creditsRow2Block(elective))}>.</span>)}
      </div>
    </div>
  );
}

/** The card's face for the editor: the shared presentational face with the visitor's saved colour setting. */
export function CourseCardFace(props: Omit<CourseCardViewProps, "colorKey"> & { colorKey?: ColorKey }) {
  const savedColorKey = useDisplaySettings((s) => s.colorKey);
  return <CourseCardView {...props} colorKey={props.colorKey ?? savedColorKey} reserveEnd />;
}

export function CourseCard({ term, index, planned, issues, sortableId, compact }: { sortableId?: string; compact?: boolean; term: TermCode; index: number; planned: PlannedCourse; issues?: HealthIssue[] }) {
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
  const actions = courseActions(term, planned, course, hiddenSeasons, compact ? "prior" : undefined);
  // Label-in-name (WCAG 2.5.3): starts with the visible text, in visible order, with no punctuation of its own:
  // "EE 2361 4 cr Introduction to Microcontrollers" (Elective sits after the code). The "·" the narrow layout draws
  // between credits and title is not in the label, so the same label matches both layouts. The warning and lock
  // state follow it, so speech input ("click EE 2361") and screen readers both work.
  const label = course
    ? `${courseCode(course)}${elective ? " Elective" : ""} ${formatCredits(course.credits)} cr ${course.title}${issues && issues.length > 0 ? `. Warning: ${issues.map((i) => i.message).join("; ")}` : ""}${locked ? `, ${lockWording(lockPhase(term, new Date(), compact ? "prior" : undefined)).locked.toLowerCase()}` : ""}`
    : "Course";
  const code = course ? courseCode(course) : "Course";
  // Re-render when the plan or this course's details change, so the arrows' targets stay current.
  usePlanStore((s) => s.plan);
  useCourseCache((s) => s.courses[planned.id]);
  const targets = locked ? { earlier: null, later: null } : moveTargets(term, planned.id, hiddenSeasons);
  const box = faceBox(elective, compact);
  // Only the desktop-layout card draws arrows (the phone layout uses the tap menu), and not when locked.
  const arrowsBelow = !mobile && !locked;
  const face = (
    <div className={box.paint}>
      <CourseCardFace course={course} lock={planned.lock} issues={issues} elective={elective} compact={compact} arrowsBelow={arrowsBelow} />
    </div>
  );

  if (mobile) {
    return (
      <li data-no-select="" className="@container relative list-none">
        <ActionMenu
          actions={actions}
          trigger={
            <button type="button" aria-label={label} className={cn("block w-full rounded-card", box.button)}>
              {face}
            </button>
          }
        />
        <CourseCardTips course={course} lock={planned.lock} issues={issues} elective={elective} compact={compact} arrowsBelow={arrowsBelow} />
        {course && <CourseInfoButton code={code} elective={elective} dragging={isDragging} compact={compact} onOpen={() => openPreview(planned.id)} />}
      </li>
    );
  }

  return (
    <ContextMenu actions={actions}>
      <li
        ref={setNodeRef}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        data-no-select=""
        className={cn("group @container relative list-none", isDragging && "opacity-40")}
        onMouseEnter={() => hoverCourse(planned.id)}
        onMouseLeave={() => hoverCourse(null)}
      >
        <button
          type="button"
          {...attributes}
          // dnd-kit marks a locked card aria-disabled (it can't be dragged), but it is operable: preview, menu, Unlock.
          aria-disabled={undefined}
          {...listeners}
          // A touch press-and-hold picks the card up (#277), so it must not also start Radix's 700ms long-press menu.
          // Locked cards can't be dragged and keep it. The right-click menu is unaffected.
          onPointerDown={(e) => {
            if (!locked && e.pointerType !== "mouse") e.stopPropagation();
          }}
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
          // No text selection or iOS callout on a long press (it picks the card up on touch, #277); touch-action stays `auto` so a swipe scrolls.
          className={cn("block w-full rounded-card select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-accent", box.button, locked ? "cursor-pointer" : "cursor-grab")}
        >
          {face}
        </button>
        <CourseCardTips course={course} lock={planned.lock} issues={issues} elective={elective} compact={compact} arrowsBelow={arrowsBelow} />
        {course && <CourseInfoButton code={code} elective={elective} dragging={isDragging} compact={compact} onOpen={() => openPreview(planned.id)} />}
        {!locked && (
          // ‹ › snap to the previous / next term the course is offered in (Hadi, 2026-10-27).
          <span className="absolute -bottom-2.5 left-1/2 z-10 hidden -translate-x-1/2 overflow-hidden rounded-full border border-border bg-surface shadow-card group-focus-within:flex group-hover:flex [@media(hover:none)]:flex [@media(pointer:coarse)]:-bottom-[5px] [@media(pointer:coarse)]:overflow-visible @max-[149px]:[@media(pointer:coarse)]:translate-x-[calc(-50%+14px)]">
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
                  className={cn(TOUCH_HIT_ARROW[dir], "relative flex h-6 min-w-6 items-center justify-center px-1 text-micro [@media(pointer:coarse)]:rounded-full text-text-secondary hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-secondary")}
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
            className="absolute z-[11] -top-2 -right-2 pointer-coarse:-top-1.5 pointer-coarse:-right-3.5 hidden h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-text-secondary shadow-card group-focus-within:flex group-hover:flex [@media(hover:none)]:flex hover:text-danger"
          >
            <CloseIcon size={12} />
          </button>
        )}
      </li>
    </ContextMenu>
  );
}
