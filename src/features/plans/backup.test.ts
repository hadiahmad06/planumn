import { describe, expect, it } from "vitest";
import { createEmptyPlan, type Plan } from "@/domain/plan";
import type { PlanRepository } from "@/contracts/plan-repository";
import { LocalPlanRepository } from "./localRepository";
import { LINKS_KEY, backUpAll, backUpPlan, backupSummary, isRetired, lockKey, planForAccount, type BackupDeps } from "./backup";

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, v),
    removeItem: (k: string) => void values.delete(k),
  } as unknown as Storage & { values: Map<string, string> };
}
const titled = (title: string): Plan => ({ ...createEmptyPlan(), title, programs: ["000821107"] });

/** An account fake that records every call, in order, together with the browser side's contents at that moment. */
function setup(options: { failFor?: (plan: Plan) => boolean; gate?: Promise<void> } = {}) {
  const store = storage();
  const browser = new LocalPlanRepository(store);
  const events: string[] = [];
  const uploaded: Plan[] = [];
  const cloud: PlanRepository = {
    list: async () => uploaded,
    get: async () => null,
    save: async (plan) => {
      events.push(`insert:${plan.title}:browser-has-${store.values.size ? "copy" : "nothing"}`);
      await options.gate;
      if (options.failFor?.(plan)) throw new Error("The account could not be reached.");
      const saved = { ...plan, id: plan.id ?? `cloud-${uploaded.length + 1}`, user_id: "user-1" };
      uploaded.push(saved);
      return saved;
    },
    softDelete: async () => {},
    recover: async () => {},
    hardDelete: async () => {},
  };
  const removing = browser.remove.bind(browser);
  browser.remove = async (id) => {
    events.push("remove");
    return removing(id);
  };
  const deps: BackupDeps = { browser, cloud, locks: store };
  return { store, browser, cloud, uploaded, events, deps };
}

describe("backUpPlan", () => {
  it("inserts into the account first and removes the browser copy only afterwards", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("My plan"));
    const outcome = await backUpPlan(plan.id!, t.deps);
    expect(outcome).toMatchObject({ kind: "done", removed: true, cloud: { id: "cloud-1", user_id: "user-1" } });
    expect(t.events).toEqual(["insert:My plan:browser-has-copy", "remove"]);
    expect(await t.browser.get(plan.id!)).toBeNull();
    expect(t.uploaded[0]).toMatchObject({ title: "My plan", programs: ["000821107"] });
    expect(t.uploaded[0].semesters).toEqual(plan.semesters);
  });

  it("sends a new account plan: no browser id, no owner, not in the recycle bin", () => {
    const sent = planForAccount({ ...titled("X"), id: "local-1", user_id: "someone", can_view: ["a"], deletion_scheduled_at: "2030-01-01T00:00:00Z" });
    expect(sent).toMatchObject({ id: null, user_id: null, can_view: [], deletion_scheduled_at: null, title: "X" });
  });

  it("keeps the browser copy and rethrows when the upload fails", async () => {
    const t = setup({ failFor: () => true });
    const plan = await t.browser.save(titled("Keep me"));
    await expect(backUpPlan(plan.id!, t.deps)).rejects.toThrow("could not be reached");
    expect(t.events).toEqual(["insert:Keep me:browser-has-copy"]);
    expect(await t.browser.get(plan.id!)).toMatchObject({ title: "Keep me" });
    // The lock is released, so a retry works.
    t.deps.cloud = { ...t.cloud, save: async (p) => ({ ...p, id: "cloud-9", user_id: "user-1" }) };
    expect((await backUpPlan(plan.id!, t.deps)).kind).toBe("done");
  });

  it("does not upload twice for a double click", async () => {
    let open!: () => void;
    const t = setup({ gate: new Promise<void>((r) => (open = r)) });
    const plan = await t.browser.save(titled("Once"));
    const first = backUpPlan(plan.id!, t.deps);
    const second = await backUpPlan(plan.id!, t.deps);
    expect(second).toEqual({ kind: "skipped", reason: "in-progress" });
    open();
    expect((await first).kind).toBe("done");
    expect(t.uploaded).toHaveLength(1);
  });

  it("does not upload when another tab holds the backup lock, and takes over an old lock", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("Two tabs"));
    t.store.setItem(lockKey(plan.id!), `${Date.now()}:other-tab`);
    expect(await backUpPlan(plan.id!, t.deps)).toEqual({ kind: "skipped", reason: "in-progress" });
    expect(t.uploaded).toHaveLength(0);
    t.store.setItem(lockKey(plan.id!), `${Date.now() - 120_000}:dead-tab`);
    expect((await backUpPlan(plan.id!, t.deps)).kind).toBe("done");
    expect(t.store.getItem(lockKey(plan.id!))).toBeNull();
  });

  it("skips a plan another tab already moved, and one in the recycle bin", async () => {
    const t = setup();
    const gone = await t.browser.save(titled("Gone"));
    await t.browser.remove(gone.id!);
    expect(await backUpPlan(gone.id!, t.deps)).toEqual({ kind: "skipped", reason: "gone" });
    const binned = await t.browser.save(titled("Binned"));
    await t.browser.softDelete(binned.id!);
    expect(await backUpPlan(binned.id!, t.deps)).toEqual({ kind: "skipped", reason: "gone" });
    expect(t.uploaded).toHaveLength(0);
    expect(await t.browser.get(binned.id!)).not.toBeNull();
  });

  it("re-checks the browser copy before removing it", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("Raced"));
    const save = t.deps.cloud.save;
    // Another tab removes the plan while this upload is in flight.
    t.deps.cloud = { ...t.cloud, save: async (p) => (await t.browser.remove(plan.id!), save(p)) };
    const outcome = await backUpPlan(plan.id!, t.deps);
    expect(outcome).toMatchObject({ kind: "done", removed: false });
    expect(t.events.filter((e) => e === "remove")).toHaveLength(1); // only the other tab's
  });

  it("reports a browser copy that could not be removed, without losing the backup", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("Stuck"));
    t.browser.remove = async () => {
      throw new Error("storage busy");
    };
    expect(await backUpPlan(plan.id!, t.deps)).toMatchObject({ kind: "done", removed: false });
    expect(t.uploaded).toHaveLength(1);
  });

  it("uploads edits made during the upload too, and keeps the browser copy if that second step fails", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("Before"));
    const newer = { ...plan, title: "After" };
    const ok = await backUpPlan(plan.id!, t.deps, plan, () => newer);
    expect(ok).toMatchObject({ kind: "done", removed: true, cloud: { id: "cloud-1", title: "After" } });
    const t2 = setup({ failFor: (p) => p.id !== null });
    const p2 = await t2.browser.save(titled("Before"));
    const r2 = await backUpPlan(p2.id!, t2.deps, p2, () => ({ ...p2, title: "After" }));
    expect(r2).toMatchObject({ kind: "done", removed: false, problem: "edits" });
    expect(await t2.browser.get(p2.id!)).not.toBeNull();
  });

  it("a retry after a failed follow-up updates the same account plan instead of inserting again", async () => {
    let failUpdates = true;
    const t = setup({ failFor: (p) => failUpdates && p.id !== null });
    const plan = await t.browser.save(titled("Before"));
    await backUpPlan(plan.id!, t.deps, plan, () => ({ ...plan, title: "After" }));
    expect(JSON.parse(t.store.getItem(LINKS_KEY)!)).toEqual({ [plan.id!]: "cloud-1" });
    failUpdates = false;
    const retry = await backUpPlan(plan.id!, t.deps);
    expect(retry).toMatchObject({ kind: "done", removed: true, cloud: { id: "cloud-1" } });
    expect(t.uploaded.map((p) => p.id)).toEqual(["cloud-1", "cloud-1"]); // one insert, one update
    expect(t.events.filter((e) => e.startsWith("insert")).length).toBe(3); // insert, failed update, retry update
    expect(await t.browser.get(plan.id!)).toBeNull();
    expect(t.store.getItem(LINKS_KEY)).toBeNull();
    expect(isRetired(plan.id)).toBe(true);
  });

  it("a retry after the browser copy could not be removed updates, then removes", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("Stuck"));
    const remove = t.browser.remove.bind(t.browser);
    t.browser.remove = async () => {
      throw new Error("storage busy");
    };
    expect(await backUpPlan(plan.id!, t.deps)).toMatchObject({ kind: "done", removed: false, problem: "remove" });
    t.browser.remove = remove;
    expect(await backUpPlan(plan.id!, t.deps)).toMatchObject({ kind: "done", removed: true, cloud: { id: "cloud-1" } });
    expect(t.uploaded.every((p) => p.id === "cloud-1")).toBe(true);
    expect(await t.browser.get(plan.id!)).toBeNull();
  });

  it("inserts a new account plan when the linked one is gone", async () => {
    const t = setup();
    const plan = await t.browser.save(titled("Gone in account"));
    t.store.setItem(LINKS_KEY, JSON.stringify({ [plan.id!]: "cloud-deleted" }));
    const inner = t.deps.cloud.save;
    t.deps.cloud = {
      ...t.cloud,
      save: async (p) => {
        if (p.id === "cloud-deleted") throw Object.assign(new Error("unavailable"), { status: 404 });
        return inner(p);
      },
    };
    expect(await backUpPlan(plan.id!, t.deps)).toMatchObject({ kind: "done", removed: true, cloud: { id: "cloud-1" } });
  });

  it("refuses an account id", async () => {
    const t = setup();
    await expect(backUpPlan("abc", t.deps)).rejects.toThrow();
  });
});

describe("backUpAll", () => {
  it("backs up live plans in order, reports progress, and leaves failures in the browser", async () => {
    const t = setup({ failFor: (p) => p.title === "B" });
    const a = await t.browser.save(titled("A"));
    const b = await t.browser.save(titled("B"));
    const c = await t.browser.save(titled("C"));
    const progress: string[] = [];
    const result = await backUpAll([a.id!, b.id!, c.id!], t.deps, (d, n) => progress.push(`${d}/${n}`));
    expect(progress).toEqual(["1/3", "2/3", "3/3"]);
    expect(result).toMatchObject({ backedUp: 2, skipped: 0, failed: [{ id: b.id }] });
    expect((await t.browser.list()).map((p) => p.title)).toEqual(["B"]);
    expect(backupSummary(result)).toBe(
      "Backed up 2 of 3 plans. 1 couldn't be backed up and is still saved in your browser.",
    );
  });

  it("is a no-op for the recycle bin: only the ids passed are uploaded", async () => {
    const t = setup();
    const live = await t.browser.save(titled("Live"));
    const binned = await t.browser.save(titled("Binned"));
    await t.browser.softDelete(binned.id!);
    const liveIds = (await t.browser.list()).filter((p) => !p.deletion_scheduled_at).map((p) => p.id!);
    const result = await backUpAll(liveIds, t.deps);
    expect(result.backedUp).toBe(1);
    expect(t.uploaded.map((p) => p.title)).toEqual(["Live"]);
    expect(await t.browser.get(binned.id!)).not.toBeNull();
    expect(await t.browser.get(live.id!)).toBeNull();
    expect(backupSummary(result)).toBe("Backed up 1 plan to your account.");
  });
});
