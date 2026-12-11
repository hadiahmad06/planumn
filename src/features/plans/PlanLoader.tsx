"use client";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FolderIcon, PlusIcon, UserIcon, UndoIcon } from "@/components/ui/icons";
import { useEffect, useState } from "react";
import type { Plan } from "@/domain/plan";
import { PlanEditor } from "@/features/plan-editor/PlanEditor";
import { CloudPlanRepository, PlanRequestError } from "./clientRepository";
import { LocalPlanRepository } from "./localRepository";
import { usePlanStore } from "@/features/plan-editor/store";
import { useAuthStore } from "@/features/auth/useAuth";
/** Written by Michael's Codex. Stale requests cannot replace a newer route's plan. */
export function PlanLoader({
  id,
  local = false,
}: {
  id: string;
  local?: boolean;
}) {
  const [state, setState] = useState<{
    plan?: Plan;
    error?: string;
    signIn?: boolean;
    damaged?: boolean;
  }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const current = usePlanStore.getState().plan;
    const cached =
      !local &&
      current?.id === id &&
      current.user_id === useAuthStore.getState().user?.id
        ? current
        : null;
    Promise.resolve()
      .then(
        () =>
          cached ??
          (local
            ? new LocalPlanRepository(window.localStorage)
            : new CloudPlanRepository()
          ).get(id),
      )
      .then((plan) => {
        if (!active) return;
        if (!plan)
          setState({
            error: local
              ? "This plan was not found in your browser."
              : "Plan not found, or you do not have access.",
          });
        else if (plan.deletion_scheduled_at)
          setState({
            error:
              "This plan is in the recycle bin. Recover it from My Plans to edit it.",
          });
        else setState({ plan });
      })
      .catch((error) => {
        if (active)
          setState({
            error:
              error instanceof Error
                ? error.message
                : "This plan could not be loaded.",
            signIn: error instanceof PlanRequestError && error.status === 401,
            damaged: error instanceof PlanRequestError && error.status === 422,
          });
      });
    return () => {
      active = false;
    };
  }, [id, local, attempt]);
  if (state.plan) return <PlanEditor initialPlan={state.plan} />;
  if (state.error)
    return (
      <main className="mx-auto max-w-lg space-y-4 p-8">
        <h1 className="text-xl font-semibold">Your plan could not be opened</h1>
        <p role="alert">{state.error}</p>
        <div className="flex flex-wrap gap-3 pt-2">
          {state.signIn && (
            <ButtonLink href={`/auth?next=${encodeURIComponent(`/plan/${id}`)}`} icon={<UserIcon />}>
              Sign in
            </ButtonLink>
          )}
          {!state.damaged && (
            <Button
              variant={state.signIn ? "secondary" : "primary"}
              icon={<UndoIcon />}
              onClick={() => {
                setState({});
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          )}
          <ButtonLink href="/plans" variant="secondary" icon={<FolderIcon />}>
            My Plans
          </ButtonLink>
          <ButtonLink href="/plan/new" variant="secondary" icon={<PlusIcon />}>
            Start a new plan
          </ButtonLink>
        </div>
      </main>
    );
  return (
    <div role="status" className="space-y-4 p-8">
      <p>Loading your plan…</p>
      <div className="h-72 animate-pulse rounded-card bg-sunken motion-reduce:animate-none" />
    </div>
  );
}
