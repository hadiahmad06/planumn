"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Plan } from "@/domain/plan";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { BrowserIcon } from "@/components/ui/icons";
import { PlanRow } from "./PlanRow";
import { LocalPlanRepository, PLANS_INDEX_KEY, isLocalPlanId } from "./localRepository";

/**
 * Hadi's Claude, 2026-12-11. The "In your browser" section of My Plans: plans saved in this browser, with
 * rename, duplicate and the 30-day recycle bin. Signed out it is the whole list; signed in it stays
 * until those plans are backed up (a later PR) or deleted. Neutral styling: being in the browser is normal.
 * Deleting forever has no dialog: a plan has to be in the recycle bin first, which is the safety net.
 */
export function BrowserPlans({ signedIn, empty }: { signedIn: boolean; empty?: ReactNode }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [bin, setBin] = useState(false);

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

  const active = plans?.filter((p) => !p.deletion_scheduled_at) ?? [];
  const binned = plans?.filter((p) => p.deletion_scheduled_at) ?? [];
  // Signed in, the section appears only while this browser still holds plans.
  if (signedIn && (!plans || plans.length === 0) && !error) return null;
  const visible = bin ? binned : active;

  return (
    <section aria-labelledby="in-your-browser" className={signedIn ? "mt-10" : "mt-6"}>
      <h2 id="in-your-browser" className="flex items-center gap-2 text-lg font-semibold">
        <BrowserIcon size={18} className="text-text-secondary" />
        In your browser
      </h2>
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
              busy={busy}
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
                void perform((repo) =>
                  action === "delete" ? repo.softDelete(id) : action === "recover" ? repo.recover(id) : repo.hardDelete(id),
                );
              }}
            />
          ))}
        </ul>
      ) : bin ? (
        <p className="py-6 text-text-secondary">Your recycle bin is empty. Plans moved here can be recovered for 30 days.</p>
      ) : (
        empty ?? <p className="py-6 text-text-secondary">No plans are saved in your browser.</p>
      )}
    </section>
  );
}
