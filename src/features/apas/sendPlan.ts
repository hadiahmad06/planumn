import { courseCode, type CourseId, type CourseSummary } from "@/domain/course";
import type { Plan } from "@/domain/plan";
import { isPriorCredit } from "@/domain/plan";
import { termLabel, type TermCode } from "@/domain/terms";
import { APAS_PROTOCOL } from "./protocol";

/**
 * L21 (Hadi's Claude): the page side of APAS injection. The student presses "Send plan to APAS overlay";
 * this builds the small payload (course code, term code, term label; no title, ids or credits) and the
 * message the extension's bridge relays. The extension keeps it in memory only, and draws labels from
 * it on APAS audit pages if the student switched the overlay on. Extension side: extension/src/inject*.js.
 */
export interface SentPlanCourse {
  code: string;
  term: TermCode;
  label: string;
}

export interface SentPlan {
  sentAt: string;
  courses: SentPlanCourse[];
}

/** Courses of the plan with known codes, in term order. "Prior credit" terms are left out: APAS already has them. */
export function buildSentPlan(plan: Plan, lookup: (id: CourseId) => Pick<CourseSummary, "dept" | "number"> | undefined, now = new Date()): SentPlan {
  const courses: SentPlanCourse[] = [];
  for (const semester of plan.semesters) {
    if (isPriorCredit(semester)) continue;
    for (const planned of semester.courses) {
      const c = lookup(planned.id);
      if (!c) continue;
      courses.push({ code: courseCode(c).toUpperCase(), term: semester.index, label: termLabel(semester.index) });
    }
  }
  return { sentAt: now.toISOString(), courses: courses.slice(0, APAS_PROTOCOL.MAX_PLAN_COURSES) };
}

export const sendPlanMessage = (plan: SentPlan) => ({ source: APAS_PROTOCOL.PAGE_SOURCE, type: APAS_PROTOCOL.SEND_PLAN, plan });

/** The bridge's answer to a send, or null if the event isn't from the extension in this window. */
export function readPlanResult(
  event: { data: unknown; origin: string; source: unknown },
  self: { origin: string; window: unknown },
): { ok: boolean; count: number } | null {
  if (event.source !== self.window || event.origin !== self.origin) return null;
  const d = event.data as Record<string, unknown> | null;
  if (!d || typeof d !== "object" || d.source !== APAS_PROTOCOL.EXTENSION_SOURCE || d.type !== APAS_PROTOCOL.PLAN_RESULT) return null;
  return { ok: d.ok === true, count: typeof d.count === "number" ? d.count : 0 };
}
