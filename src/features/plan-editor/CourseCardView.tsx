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

/** Side padding is text-indent plus a trailing inline spacer, not px-*, so a squeezed chip can shrink to its border and give its room to the credits. */
export const ELECTIVE_CHIP = "rounded-full border border-border indent-1.5 text-micro leading-4 text-text-tertiary after:inline-block after:w-1.5 after:content-['']";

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
  /** Leave room at the right edge for the editor's info button, which only shows in a card at least 180px wide (container query on the card's <li>). */
  reserveEnd?: boolean;
  /** Compact grid card (prior credit): fixed 52px height, code + credits, one-line title, info button always shown. */
  compact?: boolean;
  /** The editor draws the ‹ › arrows over the card's bottom ~21px on a coarse pointer: top-align the text there so they never cover it (see `ARROWS_BELOW`). */
  arrowsBelow?: boolean;
}

/**
 * Touch (coarse pointer) only, cards that show ‹ › arrows (unlocked): the two text rows hug the top (2px, with 16px lines instead of 21/18) instead of
 * being centred, so the arrows, which cover the card's bottom ~21px, never sit on text; the card keeps its height. The narrow
 * layout's py-0 gets the same 2px top. Hadi's Claude, 2026-12-15.
 */
export const ARROWS_BELOW = "pointer-coarse:justify-start pointer-coarse:pt-0.5 pointer-coarse:@max-[149px]:pt-0.5 pointer-coarse:[&_*]:leading-4!";

/**
 * The same for compact (prior-credit, 52px) cards, which have 4px less room above the pill: no top padding and 14px lines, so the two rows
 * end at ~29px of the card and the pill (top at ~31px) clears them with 2px to spare. Hadi's Claude, 2026-12-15.
 */
export const ARROWS_BELOW_COMPACT = "pointer-coarse:justify-start pointer-coarse:pt-0 pointer-coarse:[&_*]:leading-3.5!";

/** The touch classes for a card that shows arrows. */
export const arrowsBelowClass = (compact?: boolean) => (compact ? ARROWS_BELOW_COMPACT : ARROWS_BELOW);

/**
 * Narrow cards (the 3-column grid on tablets): the credits can't share the code's row, so they move to the
 * second row, and the editor's info button is hidden. Container queries on the card's <li> (CourseCard) and
 * no-ops where there is no container (the home preview). Literal class names so Tailwind finds them.
 */
export const NARROW = {
  /** Credits in the first row. */
  creditsRow1: (elective?: boolean) => (elective ? "@max-[214px]:hidden" : "@max-[149px]:hidden"),
  /** Credits in the second row. */
  creditsRow2: (elective?: boolean) => (elective ? "hidden @max-[214px]:inline" : "hidden @max-[149px]:inline"),
  creditsRow2Block: (elective?: boolean) => (elective ? "hidden @max-[214px]:block" : "hidden @max-[149px]:block"),
  tightY: (elective?: boolean) => (elective ? "@max-[214px]:py-0" : "@max-[149px]:py-0"),
  reserve: (elective?: boolean) => (elective ? "pr-2.5 @min-[250px]:pr-9" : "pr-2.5 @min-[180px]:pr-9"),
  infoShown: (elective?: boolean) => (elective ? "hidden @min-[250px]:flex" : "hidden @min-[180px]:flex"),
};

/** Compact cards never reflow by width: the grid's minimum column width already leaves room for both rows. */
export const COMPACT: Record<keyof typeof NARROW, (elective?: boolean) => string> = {
  creditsRow1: () => "",
  creditsRow2: () => "hidden",
  creditsRow2Block: () => "hidden",
  tightY: () => "",
  reserve: () => "pr-9",
  infoShown: () => "flex",
};

export function CourseCardView({ course, lock, dragging, issues, elective, colorKey, wrapTitle, reserveEnd, compact, arrowsBelow }: CourseCardViewProps) {
  const height = compact ? 52 : cardHeight(course);
  const narrow: typeof COMPACT = compact ? COMPACT : NARROW;
  return (
    <div
      className={cn(
        "relative flex overflow-hidden rounded-card border border-border bg-surface text-left shadow-card",
        dragging && "shadow-overlay ring-2 ring-accent/30",
      )}
      style={wrapTitle ? { minHeight: height } : { height }}
    >
      <span className="w-1 shrink-0" style={{ background: stripeColor(course, colorKey) }} />
      <div className={cn("flex min-w-0 flex-1 flex-col justify-center py-1 pl-2.5", narrow.tightY(elective), reserveEnd ? narrow.reserve(elective) : "pr-2.5", arrowsBelow && arrowsBelowClass(compact))}>
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 font-semibold whitespace-nowrap">{course ? courseCode(course) : "…"}</span>
          {/* Real spaces between the text pieces (flex layout ignores them visually): assistive tech and axe join the visible text without them ("EE 21154 crTitle"), so a label that starts with the visible text could never match (WCAG 2.5.3). */}
          {" "}
          {lock === "locked" && <LockIcon className="shrink-0 text-text-tertiary" size={12} aria-label="Locked" />}
          {issues && issues.length > 0 && (
            <span className={cn("shrink-0", issuesTone(issues))}>
              <AlertIcon size={12} aria-hidden />
            </span>
          )}
          {elective && <span className={cn(ELECTIVE_CHIP, "min-w-0 shrink truncate")}>Elective</span>}
          {" "}
          <span className={cn("ml-auto shrink-0 whitespace-nowrap text-micro text-text-secondary", narrow.creditsRow1(elective))}>{course ? `${formatCredits(course.credits)} cr` : ""}</span>
        </div>
        {" "}
        {course &&
          (height >= 52 ? (
            <span className={cn("text-micro text-text-secondary", wrapTitle ? "line-clamp-2" : "truncate")} title={wrapTitle ? undefined : course.title}>
              <span className={narrow.creditsRow2(elective)}>{formatCredits(course.credits)} cr · </span>
              {course.title}
            </span>
          ) : (
            <span className={cn("text-micro text-text-secondary", narrow.creditsRow2Block(elective))}>{formatCredits(course.credits)} cr</span>
          ))}
      </div>
    </div>
  );
}
