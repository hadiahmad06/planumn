"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createEmptyPlan } from "@/domain/plan";
import type { Plan } from "@/domain/plan";
import { PlanEditor } from "@/features/plan-editor/PlanEditor";
import { startLocalPlan } from "@/features/plans/startLocalPlan";
import { LocalPlanRepository } from "@/features/plans/localRepository";
import { Button, ButtonLink } from "@/components/ui/Button";
import { HistoryIcon, PlusIcon } from "@/components/ui/icons";

export function NewPlan() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [existing, setExisting] = useState(false);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const router = useRouter();
  // The page stays mounted but hidden after the replace to /plan/autosave (Activity); Back shows it again.
  useEffect(() => () => setStarting(false), []);
  // Signed out: save the empty plan over the autosave and move to /plan/autosave, so a reload resumes it
  // (Hadi's Claude, 2026-12-11). Signed in: edit in place; the first cloud insert moves to /plan/<id>.
  const begin = useCallback(async () => {
    setStarting(true);
    const fresh = createEmptyPlan();
    try {
      if (!(await startLocalPlan(fresh, router.replace))) setPlan(fresh);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The plan could not be saved.");
      setExisting(true);
      setStarting(false);
    }
  }, [router]);
  useEffect(() => {
    let active = true;
    new LocalPlanRepository(window.localStorage)
      .get("autosave")
      .then((saved) => {
        if (active) {
          if (saved) setExisting(true);
          else void begin();
        }
      })
      .catch((e) => {
        if (active) {
          setError(
            e instanceof Error ? e.message : "Autosave could not be read.",
          );
          setExisting(true);
        }
      });
    return () => {
      active = false;
    };
  }, [begin]);
  if (plan) return <PlanEditor initialPlan={plan} />;
  if (!existing || starting)
    return (
      <p role="status" className="p-8">
        {starting ? "Starting your plan…" : "Checking for an autosave…"}
      </p>
    );
  return (
    <main className="mx-auto max-w-lg space-y-5 p-8">
      <h1 className="text-title font-semibold">Keep your current autosave?</h1>
      <p>
        {error ||
          "Starting a new plan will replace the autosave in this browser. Your cloud plans are kept."}
      </p>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/plan/autosave" icon={<HistoryIcon />}>
          Resume autosave
        </ButtonLink>
        <Button variant="secondary" icon={<PlusIcon />} onClick={() => void begin()}>
          Replace autosave and start a plan
        </Button>
      </div>
    </main>
  );
}
