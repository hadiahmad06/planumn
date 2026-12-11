"use client";
import { useEffect } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { CloudPlanRepository } from "./clientRepository";
import { LocalPlanRepository, isLocalPlanId, planKey } from "./localRepository";
import type { PlanRepository } from "@/contracts/plan-repository";
import { useSaveState } from "./saveState";
import { connectAutosave } from "./autosaveController";
import { useRouter } from "next/navigation";
import { usePlanStore } from "@/features/plan-editor/store";
import { isRetired } from "./backup";
import { savedPlanPath } from "./savedPlanPath";
/** Browser plans (`local-` ids) always save to the browser, even when signed in; other plans use the cloud. */
function routedRepository(owner: string | null): PlanRepository {
  const local = new LocalPlanRepository(window.localStorage);
  if (!owner) return local;
  const cloud = new CloudPlanRepository();
  return {
    list: () => cloud.list(),
    get: (id) => (isLocalPlanId(id) ? local : cloud).get(id),
    // A browser plan that was backed up and removed must not be written back by a stale snapshot.
    save: (plan) =>
      isLocalPlanId(plan.id) ? (isRetired(plan.id) ? Promise.resolve(plan) : local.save(plan)) : cloud.save(plan),
    softDelete: (id) => (isLocalPlanId(id) ? local : cloud).softDelete(id),
    recover: (id) => (isLocalPlanId(id) ? local : cloud).recover(id),
    hardDelete: (id) => (isLocalPlanId(id) ? local : cloud).hardDelete(id),
  };
}

/** Written by Michael's Codex. One connection for the active auth identity. */
export function Autosave() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const owner = user?.id ?? null;
  useEffect(
    () =>
      usePlanStore.subscribe((state, previous) => {
        const path = savedPlanPath(
          previous.plan,
          state.plan,
          window.location.pathname,
        );
        if (path) router.replace(path);
      }),
    [router],
  );
  useEffect(() => {
    if (loading) return;
    let cleanup: (() => void) | undefined;
    try {
      cleanup = connectAutosave(owner, routedRepository(owner));
    } catch {
      useSaveState.setState({
        status: "error",
        error:
          "Browser storage is unavailable. Keep this page open to preserve your edits.",
      });
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      if (
        ["pending", "saving", "error"].includes(useSaveState.getState().status)
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    // Another tab wrote the plan open here (or removed it): stop saving over it and say so.
    // With nothing unsaved here, take the other tab's version. With unsaved edits, pause and let the
    // student choose: "Reload" (theirs) or "Keep this version" (SaveStatus).
    function storageChanged(event: StorageEvent) {
      const id = usePlanStore.getState().plan?.id;
      if (event.storageArea !== window.localStorage || !isLocalPlanId(id)) return;
      if (event.key !== null && event.key !== planKey(id)) return;
      const unsaved = () => ["pending", "saving", "error", "conflict"].includes(useSaveState.getState().status);
      const pause = (conflictKind: "changed" | "deleted") =>
        useSaveState.setState({ status: "conflict", conflictKind, error: null });
      new LocalPlanRepository(window.localStorage)
        .get(id)
        .then((stored) => {
          if (usePlanStore.getState().plan?.id !== id) return;
          // Moved to the recycle bin or removed elsewhere: never drop this tab's edits silently, and never say "Saved".
          if (!stored || stored.deletion_scheduled_at) return pause("deleted");
          if (unsaved()) return pause("changed");
          usePlanStore.getState().loadPlan(stored);
          useSaveState.setState({ status: "saved", savedAt: stored.last_updated, updatedElsewhere: true, error: null });
        })
        .catch(() => pause("changed"));
    }
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("storage", storageChanged);
    return () => {
      window.removeEventListener("storage", storageChanged);
      cleanup?.();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [owner, loading]);
  return null;
}
