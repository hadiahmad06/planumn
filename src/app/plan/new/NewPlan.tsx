"use client";

import { useEffect, useState } from "react";
import { createEmptyPlan } from "@/domain/plan";
import type { Plan } from "@/domain/plan";
import { PlanEditor } from "@/features/plan-editor/PlanEditor";
import { LocalPlanRepository } from "@/features/plans/localRepository";
import { Button, ButtonLink } from "@/components/ui/Button";
import { HistoryIcon, PlusIcon } from "@/components/ui/icons";

export function NewPlan() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [existing, setExisting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    new LocalPlanRepository(window.localStorage)
      .get("autosave")
      .then((saved) => {
        if (active) {
          if (saved) setExisting(true);
          else setPlan(createEmptyPlan());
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
  }, []);
  if (plan) return <PlanEditor initialPlan={plan} />;
  if (!existing)
    return (
      <p role="status" className="p-8">
        Checking for an autosave…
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
        <Button variant="secondary" icon={<PlusIcon />} onClick={() => setPlan(createEmptyPlan())}>
          Replace autosave and start a plan
        </Button>
      </div>
    </main>
  );
}
