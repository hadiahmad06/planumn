import type { Plan } from "@/domain/plan";
import { useAuthStore } from "@/features/auth/useAuth";
import { LocalPlanRepository, localPlanPath } from "./localRepository";
import { markToastPending } from "./cues";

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

/** Create a new browser plan from `plan` (always a new one, never an overwrite). Returns its URL path. */
export async function createLocalPlan(plan: Plan) {
  const saved = await new LocalPlanRepository(window.localStorage).save({ ...plan, id: null });
  markToastPending(saved.id!, window.localStorage); // the editor shows its one "Saved in your browser" toast
  return localPlanPath(saved.id!);
}

/**
 * A signed-out user has chosen `plan` (a new, imported or copied one). Save it as a new browser plan now,
 * so a reload or leaving before the first edit still finds it, then replace the URL with /plan/local/<uuid>.
 * Returns false for a signed-in user: their plan is inserted in the cloud on load and `savedPlanPath`
 * moves them to /plan/<id>. Storage errors propagate; the caller keeps its page.
 */
export async function startLocalPlan(plan: Plan, replace: (path: string) => void) {
  if (await settledUser()) return false;
  replace(await createLocalPlan(plan));
  return true;
}

/** Focus the plan's heading once the plan route has rendered it. */
export function focusPlanHeading(pathPrefix = "/plan/local/") {
  const deadline = Date.now() + 5000;
  const step = () => {
    // The opener's page can stay mounted but hidden after the route change, so take the visible heading.
    const heading =
      window.location.pathname.startsWith(pathPrefix)
        ? Array.from(document.querySelectorAll<HTMLElement>("main h1")).find((h) => h.checkVisibility())
        : undefined;
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    } else if (Date.now() < deadline) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
