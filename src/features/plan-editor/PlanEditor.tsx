"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useEffect, useState } from "react";
import { courseCode, type CourseId } from "@/domain/course";
import type { TermCode } from "@/domain/terms";
import { findSemester } from "@/domain/planOps";
import { planTermLabel, plannedCourseIds, type Plan } from "@/domain/plan";
import { useCourseCache, useCourseInfo, useCourses } from "@/features/catalog/courseCache";
import { PreviewLayer } from "@/features/preview/PreviewLayer";
import { MobileRailSection } from "@/features/requirements/MobileRailSection";
import { RequirementsRail } from "@/features/requirements/RequirementsRail";
import { useIsMobile } from "@/hooks/useIsMobile";
import { CourseCardFace } from "./CourseCard";
import { announce } from "./moveCourse";
import { CANCEL_DROP_ID, resolveDrop, type DragData, type DropData } from "./dnd";
import { PlanHeader } from "./PlanHeader";
import { Schedule } from "./Schedule";
import { hoverCourse, planActions, useEditorUi, usePlanStore } from "./store";
import { TopBar } from "./TopBar";
import { BrowserPlanBanner, BrowserPlanToast } from "@/features/plans/BrowserPlanCues";

// Prefer the droppable under the pointer; fall back to overlap (keyboard drags have no pointer).
// An overlay that cancels drops (the search dropdown) wins over the semesters underneath it.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const cancel = hits.find((h) => h.id === CANCEL_DROP_ID);
  if (cancel) return [cancel];
  return hits.length ? hits : rectIntersection(args);
};

function DragPreview({ id }: { id: CourseId }) {
  const course = useCourseInfo(id);
  return (
    <div className="w-52 cursor-grabbing">
      <CourseCardFace course={course} dragging />
    </div>
  );
}

/**
 * The whole plan view: top bar, requirements rail, schedule. Owned by Hadi's Claude.
 * Route pages (owned by Michael's Codex) load a plan and render `<PlanEditor initialPlan={plan} />`.
 */
const termOf = (d: unknown): string | null => {
  const t = (d as { term?: TermCode } | undefined)?.term;
  return t ? planTermLabel(usePlanStore.getState().plan, t) : null;
};
const nameOf = (d: unknown): string => {
  const id = (d as { courseId?: CourseId } | undefined)?.courseId;
  // Same lookup as the cards (useCourseInfo): full details, or the summary if only that has loaded.
  const cache = useCourseCache.getState();
  const c = id == null ? undefined : (cache.courses[id] ?? cache.summaries[id]);
  return c ? courseCode(c) : "Course";
};
/** Live announcements with course codes and term names, never raw sortable ids (#145). */
const a11yConfig = {
  screenReaderInstructions: {
    draggable:
      "Press Enter to open the course preview. To move this course, press Shift+Space, then the arrow keys, then Space to drop or Escape to cancel. Alt+Left and Alt+Right move it to the previous or next offered term.",
  },
  // dnd-kit's own live region keeps its last text, so Alt+Arrow moves read stale drop messages (#175).
  // Announce through the one shared region (`announce`) and return nothing so dnd-kit's stays empty.
  announcements: {
    onDragStart: ({ active }: { active: { data: { current?: unknown } } }) => {
      announce(`Picked up ${nameOf(active.data.current)}.`);
      return undefined;
    },
    onDragOver: ({ active, over }: { active: { data: { current?: unknown } }; over: { data: { current?: unknown } } | null }) => {
      const t = termOf(over?.data.current);
      announce(t ? `${nameOf(active.data.current)} is over ${t}.` : `${nameOf(active.data.current)} is not over a semester.`);
      return undefined;
    },
    onDragEnd: ({ active, over }: { active: { data: { current?: unknown } }; over: { data: { current?: unknown } } | null }) => {
      const t = termOf(over?.data.current);
      announce(t ? `${nameOf(active.data.current)} dropped in ${t}.` : `${nameOf(active.data.current)} dropped.`);
      return undefined;
    },
    onDragCancel: ({ active }: { active: { data: { current?: unknown } } }) => {
      announce(`Move cancelled. ${nameOf(active.data.current)} stays where it was.`);
      return undefined;
    },
  },
};

export function PlanEditor({ initialPlan }: { initialPlan: Plan }) {
  const loadPlan = usePlanStore((s) => s.loadPlan);
  const plan = usePlanStore((s) => s.plan);
  const [dragging, setDragging] = useState<CourseId | null>(null);
  const mobile = useIsMobile();
  useEffect(() => {
    loadPlan(initialPlan);
  }, [initialPlan, loadPlan]);
  useCourses(plan ? plannedCourseIds(plan) : []);

  const sensors = useSensors(
    // Mouse starts a drag after 5px. Touch needs a press-and-hold (250ms, finger within 5px), so a quick swipe still
    // scrolls the page and a long press picks the card up (#277). No PointerSensor: on touch it would claim a swipe.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = (e: DragStartEvent) => {
    setDragging((e.active.data.current as DragData | undefined)?.courseId ?? null);
    useEditorUi.setState({ dragging: true });
    hoverCourse(null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    useEditorUi.setState({ dragging: false });
    const current = usePlanStore.getState().plan;
    if (!current) return;
    const action = resolveDrop(
      e.active.data.current as DragData | undefined,
      e.over?.data.current as DropData | undefined,
      (term) => findSemester(current, term)?.courses.length ?? 0,
    );
    if (action?.kind === "move") planActions.moveCourse(action.from, action.to);
    // The card remounts in its new term; a keyboard drag must not drop focus to <body> (#175).
    const id = (e.active.data.current as DragData | undefined)?.courseId;
    const dest = action?.kind === "move" ? action.to.term : null;
    if (e.activatorEvent instanceof KeyboardEvent && id != null && dest)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-course-card="${dest}:${id}"]`)?.focus()),
      );
    if (action?.kind === "add") planActions.addCourse(action.term, action.courseId, action.index);
  };

  return (
    <DndContext sensors={sensors} accessibility={a11yConfig} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => {
        setDragging(null);
        useEditorUi.setState({ dragging: false });
      }}>
      {/* `relative` on the two scroll areas keeps absolutely positioned descendants (sr-only labels deep in the
          rail) inside them; without it they escape to the page and make the whole page scroll past its end. */}
      <div className="flex h-dvh flex-col">
        <TopBar />
        {plan && (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)]">
            {!mobile && (
              <aside className="relative min-h-0 overflow-y-auto border-r border-border p-4">
                <RequirementsRail plan={plan} />
              </aside>
            )}
            <main className="relative min-h-0 scroll-pt-(--sticky-h,0px) overflow-y-auto p-4 md:p-6">
              <div className="mx-auto flex max-w-6xl flex-col gap-6">
                {/* Page heading for screen readers; the visible title is the editable field below (#144). */}
                <h1 className="sr-only">{plan.title.trim() || "Untitled plan"}</h1>
                {/* Hadi's Claude: plans saved in the browser say so, quietly; the banner can be dismissed. It rides in the sticky header. */}
                <PlanHeader plan={plan} banner={<BrowserPlanBanner key={plan.id ?? "new"} plan={plan} />} />
                {mobile && <MobileRailSection plan={plan} />}
                <Schedule plan={plan} />
              </div>
            </main>
          </div>
        )}
      </div>
      <DragOverlay dropAnimation={null}>{dragging != null && <DragPreview id={dragging} />}</DragOverlay>
      <PreviewLayer />
      <BrowserPlanToast planId={plan?.id} />
    </DndContext>
  );
}
