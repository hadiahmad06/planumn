"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LocalPlanRepository, localPlanPath } from "./localRepository";

/** Hadi's Claude. /plan/autosave: the most recently edited browser plan, or /plan/new if there is none. */
export function ResumeLocalPlan() {
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    new LocalPlanRepository(window.localStorage)
      .list()
      .then((plans) => {
        if (!active) return;
        const latest = plans.find((p) => !p.deletion_scheduled_at);
        router.replace(latest ? localPlanPath(latest.id!) : "/plan/new");
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Your plans could not be read.");
      });
    return () => {
      active = false;
    };
  }, [router]);
  return error ? (
    <p role="alert" className="p-8">
      {error}
    </p>
  ) : (
    <p role="status" className="p-8">
      Opening your plan…
    </p>
  );
}
