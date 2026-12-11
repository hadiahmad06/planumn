"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Plan } from "@/domain/plan";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { BrowserIcon, TrashIcon } from "@/components/ui/icons";
import { PlanRow } from "./PlanRow";
import { LocalPlanRepository, PLANS_INDEX_KEY, isLocalPlanId } from "./localRepository";
import { CloudPlanRepository } from "./clientRepository";
import { backUpAll, backUpPlan, backupSummary, type BackupDeps } from "./backup";
import { UploadIcon } from "@/components/ui/icons";

/**
 * Hadi's Claude, 2026-12-11. The "In your browser" section of My Plans: plans saved in this browser, with
 * rename, duplicate and the 30-day recycle bin. Signed out it is the whole list; signed in it stays
 * until those plans are backed up (a later PR) or deleted. Neutral styling: being in the browser is normal.
 * Deleting forever asks first (the browser holds the only copy) and only works on plans already in the recycle bin.
 */
export function BrowserPlans({
  signedIn,
  empty,
  onBackedUp,
}: {
  signedIn: boolean;
  empty?: ReactNode;
  /** Signed in: called after plans were uploaded, so the account's list can refresh. */
  onBackedUp?: () => void;
}) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [bin, setBin] = useState(false);
  // Backup (signed in only): which row is uploading, "Back up all" progress, and per-row errors.
  const [uploading, setUploading] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState("");
  const working = uploading !== null || progress !== null;
  const [confirm, setConfirm] = useState<{ id: string; title: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const rows = await new LocalPlanRepository(window.localStorage).list();
      setPlans(rows);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your plans could not be read from this browser.");
      setPlans((previous) => previous ?? []);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    // Another tab changed the plans: refresh (the editor handles its own plan).
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea === window.localStorage && (e.key === null || e.key === PLANS_INDEX_KEY)) void refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      clearTimeout(first);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  async function perform(run: (repo: LocalPlanRepository) => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await run(new LocalPlanRepository(window.localStorage));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The change could not be saved.");
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  const deps = (): BackupDeps => ({
    browser: new LocalPlanRepository(window.localStorage),
    cloud: new CloudPlanRepository(),
    locks: window.localStorage,
  });
  async function backUpOne(plan: Plan) {
    const id = plan.id;
    if (!id || working) return;
    setUploading(id);
    setResult("");
    setRowErrors((e) => ({ ...e, [id]: "" }));
    try {
      const outcome = await backUpPlan(id, deps());
      if (outcome.kind === "skipped")
        setResult(
          outcome.reason === "in-progress"
            ? "That plan is already being backed up."
            : "That plan is no longer in your browser.",
        );
      else {
        setResult(
          outcome.removed
            ? `“${plan.title.trim() || "Untitled plan"}” is backed up to your account.`
            : `“${plan.title.trim() || "Untitled plan"}” is backed up to your account, but its copy in your browser could not be removed.`,
        );
        onBackedUp?.();
      }
    } catch (e) {
      setRowErrors((errors) => ({
        ...errors,
        [id]: `${e instanceof Error ? e.message : "The plan could not be backed up."} It is still in your browser.`,
      }));
    } finally {
      setUploading(null);
      await refresh();
    }
  }
  async function backUpEverything() {
    if (working) return;
    // Plans in the recycle bin are not backed up: only live ones.
    const ids = (plans ?? []).filter((p) => p.id && !p.deletion_scheduled_at).map((p) => p.id!);
    if (!ids.length) return;
    setResult("");
    setRowErrors({});
    setProgress({ done: 0, total: ids.length });
    try {
      const outcome = await backUpAll(ids, deps(), (done, total) => setProgress({ done, total }));
      setRowErrors(Object.fromEntries(outcome.failed.map((f) => [f.id, `${f.message} It is still in your browser.`])));
      setResult(backupSummary(outcome));
      if (outcome.backedUp) onBackedUp?.();
    } finally {
      setProgress(null);
      await refresh();
    }
  }

  const active = plans?.filter((p) => !p.deletion_scheduled_at) ?? [];
  const binned = plans?.filter((p) => p.deletion_scheduled_at) ?? [];
  // Signed in, the section appears only while this browser still holds plans.
  if (signedIn && (!plans || plans.length === 0) && !error && !result) return null;
  const visible = bin ? binned : active;

  return (
    <section aria-labelledby="in-your-browser" className={signedIn ? "mt-10" : "mt-6"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="in-your-browser" className="flex items-center gap-2 text-lg font-semibold">
          <BrowserIcon size={18} className="text-text-secondary" />
          In your browser
        </h2>
        {signedIn && active.length > 0 && (
          <Button size="sm" icon={<UploadIcon />} disabled={busy || working} onClick={() => void backUpEverything()}>
            {progress ? `Backing up ${progress.done} of ${progress.total}…` : "Back up all"}
          </Button>
        )}
      </div>
      <p className="mt-1 text-sm text-text-secondary">
        {signedIn
          ? "Plans here aren't backed up. Download a plan file to keep a copy."
          : "Plans here aren't backed up. Download a plan file, or sign in to keep them in your account."}
      </p>
      <div className="my-4">
        <SegmentedControl
          label="Plans in your browser"
          value={bin ? "bin" : "active"}
          onChange={(value) => setBin(value === "bin")}
          options={[
            { value: "active", label: `Active (${plans ? active.length : "…"})` },
            { value: "bin", label: `Recycle bin (${plans ? binned.length : "…"})` },
          ]}
        />
      </div>
      {result && (
        <p role="status" data-testid="backup-result" className="my-4 text-sm">
          {result}
        </p>
      )}
      {error && (
        <p role="alert" className="my-4 text-danger">
          {error}
        </p>
      )}
      {!plans ? (
        <p role="status">Loading your plans…</p>
      ) : visible.length ? (
        <ul>
          {visible.map((plan) => (
            <PlanRow
              key={plan.id}
              plan={plan}
              busy={busy || working}
              onBackUp={signedIn && !plan.deletion_scheduled_at ? (p) => void backUpOne(p) : undefined}
              backUpLabel={uploading === plan.id ? "Backing up…" : working ? "Back up to your account" : undefined}
              note={rowErrors[plan.id ?? ""] ? { kind: "error", text: rowErrors[plan.id ?? ""] } : undefined}
              onSave={(p) => void perform((repo) => repo.save(p))}
              onDuplicate={(p) =>
                void perform((repo) =>
                  repo.save({
                    ...p,
                    id: null,
                    title: `${p.title.trim() || "Untitled plan"} (copy)`.slice(0, 300),
                    created_at: new Date().toISOString(),
                  }),
                )
              }
              onAction={(p, action) => {
                const id = p.id;
                if (!id || !isLocalPlanId(id)) return;
                // Irreversible, and the browser holds the only copy: ask first (same dialog as account plans).
                if (action === "permanent") return setConfirm({ id, title: p.title.trim() || "Untitled plan" });
                void perform((repo) => (action === "delete" ? repo.softDelete(id) : repo.recover(id)));
              }}
            />
          ))}
        </ul>
      ) : bin ? (
        <p className="py-6 text-text-secondary">Your recycle bin is empty. Plans moved here can be recovered for 30 days.</p>
      ) : (
        empty ?? <p className="py-6 text-text-secondary">No plans are saved in your browser.</p>
      )}
      <Modal
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
        title={`Permanently delete “${confirm?.title ?? ""}”?`}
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
              const target = confirm;
              if (target) void perform((repo) => repo.hardDelete(target.id)).then(() => setConfirm(null));
            }}
          >
            {busy ? "Deleting…" : "Delete forever"}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
