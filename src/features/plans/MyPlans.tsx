"use client";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Plan } from "@/domain/plan";
import {
  updatePlanList,
  visiblePlanList,
  type OwnedPlanListView,
  type PlanListView,
} from "./ownerState";
import { plannedCourseIds } from "@/domain/plan";
import { useCourses } from "@/features/catalog/courseCache";
import { useAuth, useAuthStore } from "@/features/auth/useAuth";
import { UserMenu } from "@/features/auth/UserMenu";
import { ApasImportLink } from "@/features/apas/ApasImportLink";
import { apasImportEnabled } from "@/features/apas/flag";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  CompareIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
  UserIcon,
  HistoryIcon,
} from "@/components/ui/icons";
import { SharePlanButton } from "@/features/sharing/SharePlanButton";
import { planListSummary } from "./summary";
import { CloudPlanRepository } from "./clientRepository";

const repo = new CloudPlanRepository();
function PlanRow({
  plan,
  busy,
  onSave,
  onAction,
}: {
  plan: Plan;
  busy: boolean;
  onSave: (p: Plan) => void;
  onAction: (p: Plan, action: "delete" | "recover" | "permanent") => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(plan.title);
  const courses = useCourses(plannedCourseIds(plan));
  const { courseEntries, placeholderSlots, minimumCredits, creditsReady } =
    planListSummary(plan, courses);
  function rename(event: FormEvent) {
    event.preventDefault();
    onSave({ ...plan, title: title.trim() });
    setRenaming(false);
  }
  return (
    <li className="border-b border-border py-5 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <form onSubmit={rename} className="flex flex-wrap gap-2">
              <label className="sr-only" htmlFor={`title-${plan.id}`}>
                Plan title
              </label>
              <input
                id={`title-${plan.id}`}
                autoFocus
                maxLength={300}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="min-h-8 rounded-row border border-border-strong bg-surface px-3 py-1 focus-visible:outline-2 focus-visible:outline-accent"
              />
              <Button type="submit" size="sm" disabled={busy}>
                Save name
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setRenaming(false)}
              >
                Cancel
              </Button>
            </form>
          ) : plan.deletion_scheduled_at ? (
            <h2 className="text-lg font-medium">
              {plan.title || "Untitled plan"}
            </h2>
          ) : (
            <Link
              className="text-lg font-medium text-accent hover:underline"
              href={`/plan/${plan.id}`}
            >
              {plan.title || "Untitled plan"}
            </Link>
          )}
          <p className="mt-1 text-sm text-text-secondary">
            {courseEntries} course {courseEntries === 1 ? "entry" : "entries"}
            {placeholderSlots > 0 &&
              ` · ${placeholderSlots} placeholder ${placeholderSlots === 1 ? "slot" : "slots"}`}
            {" · "}
            {creditsReady
              ? `${minimumCredits} scheduled minimum credits`
              : "Loading credits…"}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            {plan.deletion_scheduled_at
              ? `Recovery ends ${new Date(plan.deletion_scheduled_at).toLocaleDateString()}`
              : `Updated ${new Date(plan.last_updated).toLocaleDateString()}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plan.deletion_scheduled_at ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={<UndoIcon />}
                disabled={busy}
                onClick={() => onAction(plan, "recover")}
              >
                Recover
              </Button>
              <Button
                size="sm"
                variant="danger"
                icon={<TrashIcon />}
                disabled={busy}
                onClick={() => onAction(plan, "permanent")}
              >
                Delete forever
              </Button>
            </>
          ) : (
            <>
              <SharePlanButton plan={plan} disabled={busy} />
              <Button
                size="sm"
                variant="secondary"
                icon={<PencilIcon />}
                disabled={busy}
                onClick={() => {
                  setTitle(plan.title);
                  setRenaming(true);
                }}
              >
                Rename
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<TrashIcon />}
                disabled={busy}
                onClick={() => onAction(plan, "delete")}
              >
                Move to bin
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
/** Hadi's Claude: three ways to start, shown when a signed-in account has no active plans. */
function EmptyPlans() {
  const card = "flex flex-col gap-3 rounded-card border border-border bg-surface p-5";
  return (
    <section aria-label="Start your first plan" className="py-6">
      <p className="mb-5 text-text-secondary">You have no saved plans yet. Pick a way to start.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className={card}>
          <h2 className="font-semibold">Start blank</h2>
          <p className="flex-1 text-sm text-text-secondary">Add your major, then drag courses into the semesters you want.</p>
          <ButtonLink href="/plan/new" icon={<PlusIcon />} className="self-start">
            Start a blank plan
          </ButtonLink>
        </div>
        <div className={card}>
          <h2 className="font-semibold">Import a transcript</h2>
          <p className="flex-1 text-sm text-text-secondary">Upload your unofficial transcript PDF and we fill in what you have taken.</p>
          <ButtonLink href="/plan/import" variant="secondary" icon={<UploadIcon />} className="self-start">
            Upload transcript
          </ButtonLink>
        </div>
        {apasImportEnabled() && (
          <div className={card}>
            <h2 className="font-semibold">Import from APAS</h2>
            <p className="flex-1 text-sm text-text-secondary">Bring in your degree audit with the planu.mn browser extension.</p>
            <ApasImportLink className={buttonClasses({ variant: "secondary", className: "self-start" })}>
              <UploadIcon />
              Import from APAS
            </ApasImportLink>
          </div>
        )}
      </div>
    </section>
  );
}
/** Written by Michael's Codex. Counts include repeated courses, as saved in semesters. */
export function MyPlans() {
  const { user, loading, error: authError, unavailable } = useAuth();
  const owner = user?.id ?? null;
  const [state, setState] = useState<OwnedPlanListView | null>(null);
  const { plans, error, busy, confirm } = visiblePlanList(
    state,
    loading ? null : owner,
  );
  const [deleted, setDeleted] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const update = useCallback(
    (patch: Partial<PlanListView>) => {
      setState((previous) =>
        updatePlanList(
          previous,
          owner,
          useAuthStore.getState().user?.id ?? null,
          patch,
        ),
      );
    },
    [owner],
  );
  const setError = (error: string) => update({ error });
  const setBusy = (busy: boolean) => update({ busy });
  const setConfirm = (confirm: PlanListView["confirm"]) => update({ confirm });
  const refresh = useCallback(async () => {
    if (!owner || useAuthStore.getState().user?.id !== owner) return;
    const rows = await repo.list();
    setSkipped(repo.skipped);
    update({ plans: rows });
  }, [owner, update]);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    repo
      .list()
      .then((rows) => {
        if (active) {
          setSkipped(repo.skipped);
          update({ plans: rows, error: "" });
        }
      })
      .catch((e) => {
        if (active)
          update({
            error:
              e instanceof Error
                ? e.message
                : "Your plans could not be loaded.",
          });
      });
    return () => {
      active = false;
    };
  }, [owner, update]);
  async function perform(run: () => Promise<unknown>) {
    if (!owner || useAuthStore.getState().user?.id !== owner) return;
    setBusy(true);
    setError("");
    try {
      await run();
      await refresh();
      setConfirm(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The change could not be saved.",
      );
      try {
        await refresh();
      } catch {
        /* Keep existing rows visible. */
      }
    } finally {
      setBusy(false);
    }
  }
  function action(plan: Plan, action: "delete" | "recover" | "permanent") {
    if (!plan.id) return;
    const id = plan.id;
    if (action === "permanent")
      setConfirm({
        title: `Permanently delete “${plan.title || "Untitled plan"}”?`,
        run: () => repo.hardDelete(id),
      });
    else
      void perform(() =>
        action === "delete" ? repo.softDelete(id) : repo.recover(id),
      );
  }
  const visible =
    plans?.filter((p) => Boolean(p.deletion_scheduled_at) === deleted) ?? [];
  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <nav className="mb-12 flex items-center justify-between">
        <Link href="/" className="text-xl font-semibold text-accent">
          planu.mn
        </Link>
        <UserMenu />
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-title font-semibold">My Plans</h1>
        <div className="grid w-full gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <ButtonLink href="/plans/compare" variant="secondary" icon={<CompareIcon />}>
            Compare plans
          </ButtonLink>
          <ButtonLink href="/plan/import" variant="secondary" icon={<UploadIcon />}>
            Import transcript
          </ButtonLink>
          {/* A2 (#100): hidden while the APAS import flag is off. A full page load, so the extension's bridge runs. */}
          <ApasImportLink className={buttonClasses({ variant: "secondary" })}>
            <UploadIcon />
            Import from APAS
          </ApasImportLink>
          <ButtonLink href="/plan/new" icon={<PlusIcon />} className="max-sm:order-first">
            New plan
          </ButtonLink>
        </div>
      </div>
      {loading ? (
        <p role="status" className="mt-8">
          Checking your account…
        </p>
      ) : !user ? (
        <div className="mt-8 max-w-xl space-y-5 rounded-card border border-border bg-surface p-4 sm:p-6">
          <p>
            {authError ||
              "Sign in to see your cloud plans. Your browser autosave is available without an account."}
          </p>
          <div className="flex flex-wrap gap-3">
            {!unavailable && (
              <ButtonLink href="/auth?next=%2Fplans" icon={<UserIcon />} className="max-sm:w-full">
                Sign in
              </ButtonLink>
            )}
            <ButtonLink href="/plan/autosave" variant={unavailable ? "primary" : "secondary"} icon={<HistoryIcon />} className="max-sm:w-full">
              Resume browser autosave
            </ButtonLink>
          </div>
        </div>
      ) : (
        <>
          <div className="my-6 flex flex-wrap items-center gap-3">
            <SegmentedControl
              label="Plan list"
              value={deleted ? "bin" : "active"}
              onChange={(value) => setDeleted(value === "bin")}
              options={[
                {
                  value: "active",
                  label: `Active (${plans?.filter((p) => !p.deletion_scheduled_at).length ?? "…"})`,
                },
                {
                  value: "bin",
                  label: `Recycle bin (${plans?.filter((p) => p.deletion_scheduled_at).length ?? "…"})`,
                },
              ]}
            />
            {deleted && visible.length > 0 && (
              <Button
                size="sm"
                variant="danger"
                icon={<TrashIcon />}
                disabled={busy}
                onClick={() =>
                  setConfirm({
                    title: "Permanently clear the recycle bin?",
                    run: async () => {
                      for (const plan of visible)
                        if (plan.id) await repo.hardDelete(plan.id);
                    },
                  })
                }
              >
                Clear deleted
              </Button>
            )}
          </div>
          {error && (
            <div role="alert" className="my-4 text-danger">
              {error}{" "}
              <Button
                size="sm"
                variant="secondary"
                className="ml-1 align-middle"
                onClick={() => void perform(refresh)}
              >
                Try again
              </Button>
            </div>
          )}
          {skipped > 0 && (
            <p role="status" className="my-4 text-text-secondary">
              {skipped === 1
                ? "1 saved plan could not be read and is hidden."
                : `${skipped} saved plans could not be read and are hidden.`}
            </p>
          )}
          {!plans && !error ? (
            <p role="status">Loading your plans…</p>
          ) : visible.length ? (
            <ul>
              {visible.map((plan) => (
                <PlanRow
                  key={plan.id}
                  plan={plan}
                  busy={busy}
                  onSave={(p) => void perform(() => repo.save(p))}
                  onAction={action}
                />
              ))}
            </ul>
          ) : deleted ? (
            <p className="py-8 text-text-secondary">
              Your recycle bin is empty. Plans moved here can be recovered for 30 days.
            </p>
          ) : (
            <EmptyPlans />
          )}
        </>
      )}
      <Modal
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
        title={confirm?.title || "Delete plans"}
        description="This removes the selected plan data permanently. It cannot be recovered."
      >
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            icon={<TrashIcon />}
            disabled={busy}
            onClick={() => {
              if (confirm) void perform(confirm.run);
            }}
          >
            {busy ? "Deleting…" : "Delete forever"}
          </Button>
        </div>
      </Modal>
    </main>
  );
}
