import { courseCode, formatCredits, type CourseSummary } from "@/domain/course";
import type { PlannedCourse } from "@/domain/plan";
import type { HealthIssue } from "@/domain/health";
import { cn } from "@/components/ui/cn";
import { AlertIcon, LockIcon } from "@/components/ui/icons";
import { stripeColor } from "./courseColor";
import type { ColorKey } from "./displaySettings";

/**
 * The course card's face, presentational only: no stores, hooks or drag-and-drop, so the home page preview can
 * render it on the server without shipping the editor's code. `CourseCardFace` (./CourseCard.tsx) is this plus
 * the saved colour setting. Written by Hadi's Claude (split out of CourseCard.tsx).
 */

/** Card height grows with credits so a semester's load is visible at a glance (2026 redesign). */
export function cardHeight(course: CourseSummary | undefined) {
  return Math.max(44, (course?.credits.max ?? 3) * 12 + 8);
}

export const ELECTIVE_CHIP = "shrink-0 rounded-full border border-border px-1.5 text-[10px] leading-4 text-text-tertiary";

const issuesTone = (issues: HealthIssue[]) => (issues.some((i) => i.severity === "warning") ? "text-warning" : "text-text-tertiary");

export interface CourseCardViewProps {
  course: CourseSummary | undefined;
  lock?: PlannedCourse["lock"];
  dragging?: boolean;
  issues?: HealthIssue[];
  /** B11: counts toward none of the plan's program requirements. */
  elective?: boolean;
  /** Stripe colouring: "department", "level" or "none". */
  colorKey: ColorKey;
  /** Let the title wrap to two lines instead of one truncated line (only for inert displays, where it can't be revealed). */
  wrapTitle?: boolean;
  /** Leave room at the right edge for the editor's info button (an overlay the interactive card adds). */
  reserveEnd?: boolean;
}

export function CourseCardView({ course, lock, dragging, issues, elective, colorKey, wrapTitle, reserveEnd }: CourseCardViewProps) {
  return (
    <div
      className={cn(
        "relative flex overflow-hidden rounded-card border border-border bg-surface text-left shadow-card",
        dragging && "shadow-overlay ring-2 ring-accent/30",
      )}
      style={wrapTitle ? { minHeight: cardHeight(course) } : { height: cardHeight(course) }}
    >
      <span className="w-1 shrink-0" style={{ background: stripeColor(course, colorKey) }} />
      <div className={cn("flex min-w-0 flex-1 flex-col justify-center py-1 pl-2.5", reserveEnd ? "pr-9" : "pr-2.5")}>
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
        {course && cardHeight(course) >= 52 && <span className={cn("text-micro text-text-secondary", wrapTitle ? "line-clamp-2" : "truncate")}>{course.title}</span>}
      </div>
    </div>
  );
}
