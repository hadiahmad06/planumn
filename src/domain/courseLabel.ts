import { courseCode, formatCredits, type CourseId, type CourseSummary } from "./course";

/**
 * What to print for a plan entry whose course may not be in the client cache yet. "Unknown course" is only true
 * once the catalog answered without it; while the request is in flight (or after it failed) the wording says so.
 * Written by Hadi's Claude.
 */
export function courseLine(
  id: CourseId,
  courses: Record<CourseId, CourseSummary | undefined>,
  missing: Record<CourseId, true | undefined>,
  failed: boolean,
): { heading: string; detail: string } {
  const course = courses[id];
  if (course) return { heading: courseCode(course), detail: `${course.title} · ${formatCredits(course.credits)} cr` };
  if (missing[id]) return { heading: "Unknown course", detail: "Not found in the catalog" };
  if (failed) return { heading: "Course not loaded", detail: "Catalog details could not load" };
  return { heading: "Loading…", detail: "Loading catalog details…" };
}
