"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createEmptyPlan } from "@/domain/plan";
import type { Plan } from "@/domain/plan";
import { PlanEditor } from "@/features/plan-editor/PlanEditor";
import { startLocalPlan } from "@/features/plans/startLocalPlan";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FolderIcon, PlusIcon } from "@/components/ui/icons";

export function NewPlan() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  const router = useRouter();
  // Signed out: always a new plan in the browser, then replace the URL with /plan/local/<uuid> so a reload
  // resumes it; nothing is overwritten, so nothing is asked (Hadi's Claude, 2026-12-11). Signed in: edit in
  // place; the first cloud insert moves to /plan/<id>.
  const begin = useCallback(async () => {
    setError("");
    const fresh = createEmptyPlan();
    try {
      if (!(await startLocalPlan(fresh, router.replace))) setPlan(fresh);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The plan could not be saved.");
    }
  }, [router]);
  // The deferred start survives React's double effect run in dev (the first is cleaned up before it fires). The
  // page stays mounted but hidden after the replace (Activity); showing it again for a fresh visit starts again.
  useEffect(() => {
    const timer = setTimeout(() => void begin(), 0);
    return () => {
      clearTimeout(timer);
      setError("");
    };
  }, [begin]);
  if (plan) return <PlanEditor initialPlan={plan} />;
  if (!error)
    return (
      <p role="status" className="p-8">
        Starting your plan…
      </p>
    );
  return (
    <main className="mx-auto max-w-lg space-y-5 p-8">
      <h1 className="text-title font-semibold">Your plan could not be started</h1>
      <p role="alert">{error}</p>
      <div className="flex flex-wrap gap-3">
        <Button icon={<PlusIcon />} onClick={() => void begin()}>
          Try again
        </Button>
        <ButtonLink href="/plans" variant="secondary" icon={<FolderIcon />}>
          My Plans
        </ButtonLink>
      </div>
    </main>
  );
}
