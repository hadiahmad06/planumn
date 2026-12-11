"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Plan } from "@/domain/plan";
import {
  updatePlanList,
  visiblePlanList,
  type OwnedPlanListView,
  type PlanListView,
} from "./ownerState";
import { useAuth, useAuthStore } from "@/features/auth/useAuth";
import { UserMenu } from "@/features/auth/UserMenu";
import { ApasImportLink } from "@/features/apas/ApasImportLink";
import { apasImportEnabled } from "@/features/apas/flag";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  CompareIcon,
  FolderIcon,
  PlusIcon,
  TrashIcon,
  UploadIcon,
  UserIcon,
} from "@/components/ui/icons";
import { CloudPlanRepository } from "./clientRepository";
import { PlanRow } from "./PlanRow";
import { BrowserPlans, focusBackedUpPlan } from "./BrowserPlans";
import { focusAfterRowRemoved, neighbourId } from "./rowFocus";
import { openPlanFile, PLAN_FILE_EXTENSION } from "./planFile";

const repo = new CloudPlanRepository();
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
/** Hadi's Claude: "Open a plan file" opens a downloaded `.planumn.json` as a NEW plan in the browser. */
function OpenPlanFile({ onError }: { onError: (message: string) => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const take = (el: HTMLInputElement) => {
    const file = el.files?.[0];
    el.value = "";
    if (!file) return;
    onError("");
    openPlanFile(file).then(
      (path) => router.push(path),
      (e) => onError(e instanceof Error ? e.message : "That file could not be opened."),
    );
  };
  // A file chosen before the page finished loading fires no React change event: pick it up on mount.
  useEffect(() => {
    if (input.current?.files?.length) take(input.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={`${PLAN_FILE_EXTENSION},.json,application/json`}
        aria-label="Plan file"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => take(event.currentTarget)}
      />
      <Button variant="secondary" icon={<FolderIcon />} onClick={() => input.current?.click()}>
        Open a plan file
      </Button>
    </>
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
  const [fileError, setFileError] = useState("");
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
  async function perform(run: () => Promise<unknown>): Promise<boolean> {
    if (!owner || useAuthStore.getState().user?.id !== owner) return false;
    let ok = true;
    setBusy(true);
    setError("");
    try {
      await run();
      await refresh();
      setConfirm(null);
    } catch (e) {
      ok = false;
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
    return ok;
  }
  function action(plan: Plan, action: "delete" | "recover" | "permanent") {
    if (!plan.id) return;
    const id = plan.id;
    if (action === "permanent")
      setConfirm({
        title: `Permanently delete “${plan.title || "Untitled plan"}”?`,
        run: () => repo.hardDelete(id),
      });
    else {
      const next = neighbourId(visible.map((v) => v.id), id);
      void perform(() =>
        action === "delete" ? repo.softDelete(id) : repo.recover(id),
      ).then((ok) => {
        if (ok) focusAfterRowRemoved(id, next, null);
      });
    }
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
          <OpenPlanFile onError={setFileError} />
          <ButtonLink href="/plan/new" icon={<PlusIcon />} className="max-sm:order-first">
            New plan
          </ButtonLink>
        </div>
      </div>
      {fileError && (
        <p role="alert" className="mt-4 text-danger">
          {fileError}
        </p>
      )}
      {loading ? (
        <p role="status" className="mt-8">
          Checking your account…
        </p>
      ) : !user ? (
        <>
          {(authError || !unavailable) && (
            <div className="mt-8 flex max-w-xl flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 basis-60">
                {authError || "Sign in to see plans saved in your account."}
              </p>
              {!unavailable && (
                <ButtonLink href="/auth?next=%2Fplans" icon={<UserIcon />} className="max-sm:w-full">
                  Sign in
                </ButtonLink>
              )}
            </div>
          )}
          <BrowserPlans signedIn={false} empty={<EmptyPlans />} />
        </>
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
                  onSave={(p) => perform(() => repo.save(p))}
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
          <BrowserPlans
            signedIn
            onBackedUp={async (ids) => {
              await refresh().catch(() => {});
              focusBackedUpPlan(ids[0]);
            }}
          />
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
