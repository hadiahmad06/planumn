import { Suspense } from "react";
import { NewPlan } from "./NewPlan";

/**

 * New empty plan: signed out it becomes a new plan in the browser at /plan/local/<uuid>; signed in it opens
 * in place. Suspense because the plan's
 * start term depends on today's date, so it must render per request.
 */
export default function NewPlanPage() {
  return (
    <Suspense fallback={null}>
      <NewPlan />
    </Suspense>
  );
}
