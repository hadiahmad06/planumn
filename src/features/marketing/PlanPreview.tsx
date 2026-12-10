import { formatCredits } from "@/domain/course";
import { GRADUATION_CREDITS } from "@/domain/health";
import { academicYearLabel, termLabel } from "@/domain/terms";
import { cn } from "@/components/ui/cn";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { CourseCardView } from "@/features/plan-editor/CourseCardView";
import { SemesterFrame } from "@/features/plan-editor/SemesterFrame";
import { RequirementHeader } from "@/features/requirements/RequirementHeader";
import { SAMPLE_AUDIT, SAMPLE_CREDITS, SAMPLE_YEARS } from "./samplePlan";

const PILL = "flex items-center gap-1.5 rounded-full border bg-surface px-2.5 py-1";

/**
 * A read-only picture of the planner for the home page (Hadi's Claude). Same components as the editor:
 * `CourseCardView` (the course card; `CourseCardFace` is this plus the saved colour setting), `SemesterFrame`
 * (semester boxes, shared with `SemesterColumn`), `RequirementHeader` (the rail row's header, shared with
 * `RequirementItem`) and `ProgressRing`, all presentational, so none of the editor's client code ships here, fed a static sample (./samplePlan.ts) and the real
 * requirement evaluator. It renders on the server, mounts no drag-and-drop, stores or autosave, and fetches
 * nothing. `inert` takes it out of tab order and the accessibility tree, so the caption is its text alternative;
 * the editor's own Schedule and rail need the course cache, drag-and-drop and plan store, so they are not
 * mounted here.
 */
export function PlanPreview({ className }: { className?: string }) {
  const { filled, units } = SAMPLE_AUDIT;
  return (
    <figure className={cn("min-w-0", className)}>
      <div inert aria-hidden className="select-none rounded-modal border border-border-strong bg-surface p-4 shadow-overlay sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-4">
          <p className="min-w-0 flex-1 text-[22px] leading-tight font-semibold max-sm:basis-full">My CS plan</p>
          <span className={cn(PILL, "border-border")}>
            <ProgressRing value={filled} total={units} size={16} />
            <span>
              <strong className="text-text-primary">{filled}</strong>/{units} requirements
            </span>
          </span>
          <span className={cn(PILL, "border-border text-text-secondary")}>
            <span>
              <strong className="text-text-primary">{SAMPLE_CREDITS}</strong>/{GRADUATION_CREDITS} cr
            </span>
          </span>
        </div>

        <div className="flex flex-col gap-4">
          {SAMPLE_YEARS.map((year, i) => (
            <div key={year.startYear} className={cn("flex flex-col gap-2", i > 0 && "max-sm:hidden")}>
              <p className="flex items-center gap-1.5 font-semibold">
                <span aria-hidden className="inline-block rotate-90 text-micro text-text-tertiary">
                  ▶
                </span>
                {academicYearLabel(year.startYear)}
                <span className="text-micro font-normal text-text-tertiary">
                  {year.semesters.reduce((n, s) => n + s.courses.length, 0)} courses ·{" "}
                  {year.semesters.reduce((n, s) => n + s.courses.reduce((m, c) => m + c.credits.min, 0), 0)} cr
                </span>
              </p>
              <div className="grid gap-3 max-sm:grid-cols-1 sm:grid-cols-2">
                {year.semesters.map((semester) => {
                  const label = termLabel(semester.term);
                  return (
                    <SemesterFrame
                      key={semester.term}
                      label={label}
                      heading={<span className="text-micro font-semibold tracking-wide text-text-secondary uppercase">{label}</span>}
                      credits={formatCredits({ min: semester.courses.reduce((n, c) => n + c.credits.min, 0), max: semester.courses.reduce((n, c) => n + c.credits.max, 0) })}
                    >
                      <ul className="flex flex-1 flex-col gap-1.5">
                        {semester.courses.map((course) => (
                          <li key={course.id} className="list-none">
                            <CourseCardView course={course} colorKey="department" wrapTitle />
                          </li>
                        ))}
                      </ul>
                    </SemesterFrame>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex items-baseline gap-2">
            <h3 className="min-w-0 flex-1 font-semibold">{SAMPLE_AUDIT.program.name}</h3>
            <span className="shrink-0 text-micro text-text-secondary">
              {filled}/{units}
            </span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {SAMPLE_AUDIT.requirements.map((result) => (
              <li key={result.requirement.id} className="rounded-card bg-surface shadow-card">
                <RequirementHeader name={result.requirement.name} filled={result.filled} units={result.units} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figcaption className="mt-3 px-1 text-xs leading-relaxed text-text-secondary">
        Example plan with real UMN courses, shown read-only. It is not a recommended sequence and lists only part of
        the Computer Science B.S. requirements.
      </figcaption>
    </figure>
  );
}
