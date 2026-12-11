import { usePlanStore } from "@/features/plan-editor/store";
import { LocalPlanRepository } from "./localRepository";
import { useSaveState } from "./saveState";
import { focusPlanHeading } from "./startLocalPlan";

/** Hadi's Claude. Actions for a plan another tab changed while this tab had unsaved edits. */

/** Take the other tab's version into the editor. */
export async function reloadFromOtherTab() {
  const id = usePlanStore.getState().plan?.id;
  if (!id) return;
  try {
    const stored = await new LocalPlanRepository(window.localStorage).get(id);
    if (!stored || stored.deletion_scheduled_at) return;
    usePlanStore.getState().loadPlan(stored);
    useSaveState.setState({
      status: "saved",
      savedAt: stored.last_updated,
      updatedElsewhere: true,
      conflictKind: null,
      error: null,
    });
    focusPlanHeading();
  } catch (e) {
    useSaveState.setState({
      status: "error",
      error: e instanceof Error ? e.message : "The plan could not be reloaded.",
    });
  }
}

/** Write this tab's plan over the other tab's and resume autosave. */
export function keepThisVersion() {
  useSaveState.setState({ status: "pending", conflictKind: null, error: null });
  useSaveState.getState().retry();
  focusPlanHeading();
}
