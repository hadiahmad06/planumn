import type { Plan } from "@/domain/plan";
import { useAuthStore } from "@/features/auth/useAuth";
import { LocalPlanRepository } from "./localRepository";

/** Hadi's Claude, 2026-12-11. Resolves with the signed-in user once auth has settled (null when signed out). */
function settledUser() {
  const settled = () => !useAuthStore.getState().loading;
  const user = () => useAuthStore.getState().user;
  if (settled()) return Promise.resolve(user());
  return new Promise<ReturnType<typeof user>>((resolve) => {
    const stop = useAuthStore.subscribe(() => {
      if (!settled()) return;
      stop();
      resolve(user());
    });
  });
}

/**
 * A signed-out user has chosen `plan` (a new or imported one). Write it over the browser autosave now,
 * so a reload or leaving before the first edit never brings back the old autosave or the replace prompt,
 * then move to /plan/autosave, which loads it through PlanLoader like any resume. Returns false for a
 * signed-in user: their plan is inserted in the cloud on load and `savedPlanPath` moves them to /plan/<id>.
 * Storage errors propagate; the caller keeps its prompt.
 */
export async function startLocalPlan(plan: Plan, replace: (path: string) => void) {
  if (await settledUser()) return false;
  await new LocalPlanRepository(window.localStorage).save(plan);
  replace("/plan/autosave");
  return true;
}

/** Focus the plan's heading once /plan/autosave has rendered it. */
export function focusPlanHeading() {
  const deadline = Date.now() + 5000;
  const step = () => {
    // The opener's page can stay mounted but hidden after the route change, so take the visible heading.
    const heading =
      window.location.pathname === "/plan/autosave"
        ? Array.from(document.querySelectorAll<HTMLElement>("main h1")).find((h) => h.checkVisibility())
        : undefined;
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    } else if (Date.now() < deadline) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
