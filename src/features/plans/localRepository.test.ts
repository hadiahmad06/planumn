import { describe, expect, it } from "vitest";
import { STORAGE_FULL_MESSAGE } from "./storageErrors";
import { createEmptyPlan } from "@/domain/plan";
import {
  AUTOSAVE_KEY,
  LocalPlanRepository,
  PLANS_INDEX_KEY,
  isLocalPlanId,
  localIdFromUrl,
  localPlanPath,
  planKey,
} from "./localRepository";

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, v),
    removeItem: (k: string) => void values.delete(k),
  } as unknown as Storage & { values: Map<string, string> };
}
const titled = (title: string) => ({ ...createEmptyPlan(), title });

describe("LocalPlanRepository", () => {
  it("saves several plans with distinct local ids and lists newest first", async () => {
    const repo = new LocalPlanRepository(storage());
    const a = await repo.save(titled("A"));
    await new Promise((r) => setTimeout(r, 5));
    const b = await repo.save(titled("B"));
    expect(a.id).toMatch(/^local-[0-9a-f-]{36}$/);
    expect(b.id).not.toBe(a.id);
    expect((await repo.list()).map((p) => p.title)).toEqual(["B", "A"]);
    expect(await repo.get(a.id!)).toMatchObject({ title: "A", user_id: null });
  });

  it("updates in place when the plan already has an id", async () => {
    const store = storage();
    const repo = new LocalPlanRepository(store);
    const a = await repo.save(titled("A"));
    await repo.save({ ...a, title: "A2" });
    expect(await repo.list()).toHaveLength(1);
    expect(JSON.parse(store.values.get(PLANS_INDEX_KEY)!)[0]).toMatchObject({ id: a.id, title: "A2" });
  });

  it("maps URL uuids to ids and back", () => {
    expect(localIdFromUrl("abc")).toBe("local-abc");
    expect(localPlanPath("local-abc")).toBe("/plan/local/abc");
    expect(isLocalPlanId("local-abc")).toBe(true);
    expect(isLocalPlanId("abc")).toBe(false);
    expect(isLocalPlanId(null)).toBe(false);
  });

  it("returns null for ids that are not browser plans or are missing", async () => {
    const repo = new LocalPlanRepository(storage());
    expect(await repo.get("autosave")).toBeNull();
    expect(await repo.get("local-nope")).toBeNull();
  });

  it("soft-deletes for 30 days, recovers, purges expired and hard-deletes", async () => {
    const store = storage();
    const repo = new LocalPlanRepository(store);
    const a = await repo.save(titled("A"));
    await repo.softDelete(a.id!);
    const deleted = (await repo.get(a.id!))!;
    const days = (Date.parse(deleted.deletion_scheduled_at!) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    await repo.recover(a.id!);
    expect((await repo.get(a.id!))!.deletion_scheduled_at).toBeNull();
    // Expired: scheduled in the past.
    store.setItem(planKey(a.id!), JSON.stringify({ ...a, deletion_scheduled_at: "2020-01-01T00:00:00.000Z" }));
    store.setItem(
      PLANS_INDEX_KEY,
      JSON.stringify([{ id: a.id, title: "A", last_updated: a.last_updated, deletion_scheduled_at: "2020-01-01T00:00:00.000Z" }]),
    );
    expect(await repo.list()).toEqual([]);
    expect(store.getItem(planKey(a.id!))).toBeNull();
    const b = await repo.save(titled("B"));
    await expect(repo.hardDelete(b.id!)).rejects.toThrow("recycle bin");
    expect(store.getItem(planKey(b.id!))).not.toBeNull();
    expect((await repo.list()).map((p) => p.id)).toEqual([b.id]);
    await repo.softDelete(b.id!);
    await repo.hardDelete(b.id!);
    expect(await repo.list()).toEqual([]);
    expect(store.getItem(planKey(b.id!))).toBeNull();
  });

  it("never reports a failed save as saved", async () => {
    const store = storage();
    store.setItem = () => {
      throw new Error("Quota exceeded");
    };
    await expect(new LocalPlanRepository(store).save(titled("A"))).rejects.toThrow(STORAGE_FULL_MESSAGE);
  });

  it("keeps a damaged plan on disk and still lists the others", async () => {
    const store = storage();
    const repo = new LocalPlanRepository(store);
    const a = await repo.save(titled("A"));
    const b = await repo.save(titled("B"));
    store.setItem(planKey(a.id!), "broken");
    expect((await repo.list()).map((p) => p.title)).toEqual(["B"]);
    await expect(repo.get(a.id!)).rejects.toThrow();
    expect(store.getItem(planKey(a.id!))).toBe("broken");
    expect(b.id).toBeTruthy();
  });
});

describe("migration of the old single autosave", () => {
  it("turns the autosave into the first plan, keeping title and contents, then removes the old key", async () => {
    const store = storage();
    const old = { ...titled("My old plan"), id: "remote", user_id: "x" };
    store.setItem(AUTOSAVE_KEY, JSON.stringify(old));
    const repo = new LocalPlanRepository(store);
    const plans = await repo.list();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ title: "My old plan", user_id: null });
    expect(isLocalPlanId(plans[0].id)).toBe(true);
    expect(plans[0].semesters).toEqual(old.semesters);
    expect(store.getItem(AUTOSAVE_KEY)).toBeNull();
    // Idempotent, and the plan is reachable by get().
    expect(await repo.list()).toHaveLength(1);
    expect(await repo.get(plans[0].id!)).toMatchObject({ title: "My old plan" });
  });

  it("falls back to the 2025 `plan` key", async () => {
    const store = storage();
    store.setItem("plan", JSON.stringify({ ...titled("2025"), id: "r", user_id: "u" }));
    const plans = await new LocalPlanRepository(store).list();
    expect(plans).toMatchObject([{ title: "2025", user_id: null }]);
    expect(store.getItem("plan")).toBeNull();
  });

  it("keeps the old key when the new write fails", async () => {
    const store = storage();
    store.setItem(AUTOSAVE_KEY, JSON.stringify(titled("Keep me")));
    const real = store.setItem;
    store.setItem = () => {
      throw new Error("Quota exceeded");
    };
    await expect(new LocalPlanRepository(store).list()).rejects.toThrow(STORAGE_FULL_MESSAGE);
    expect(store.getItem(AUTOSAVE_KEY)).not.toBeNull();
    store.setItem = real;
    expect(await new LocalPlanRepository(store).list()).toHaveLength(1);
  });

  it("migrating twice (two tabs) yields one plan", async () => {
    const store = storage();
    const raw = JSON.stringify(titled("Once"));
    store.setItem(AUTOSAVE_KEY, raw);
    await new LocalPlanRepository(store).list();
    store.setItem(AUTOSAVE_KEY, raw); // the second tab read it before the first removed it
    expect(await new LocalPlanRepository(store).list()).toHaveLength(1);
  });

  it("re-adds a migrated plan the index lost, and only then removes the old key", async () => {
    const store = storage();
    const raw = JSON.stringify(titled("Half done"));
    store.setItem(AUTOSAVE_KEY, raw);
    await new LocalPlanRepository(store).list();
    const id = JSON.parse(store.values.get(PLANS_INDEX_KEY)!)[0].id;
    // A tab died after writing the plan key but before the index: the old key is still there.
    store.values.delete(PLANS_INDEX_KEY);
    store.setItem(AUTOSAVE_KEY, raw);
    const plans = await new LocalPlanRepository(store).list();
    expect(plans.map((p) => p.id)).toEqual([id]);
    expect(JSON.parse(store.values.get(PLANS_INDEX_KEY)!)).toHaveLength(1);
    expect(store.getItem(AUTOSAVE_KEY)).toBeNull();
  });

  it("leaves an unreadable autosave alone", async () => {
    const store = storage();
    store.setItem(AUTOSAVE_KEY, "broken");
    expect(await new LocalPlanRepository(store).list()).toEqual([]);
    expect(store.getItem(AUTOSAVE_KEY)).toBe("broken");
  });
});

describe("purging expired plans", () => {
  it("does not purge a plan whose own data says it was recovered (stale index), and repairs the index", async () => {
    const store = storage();
    const repo = new LocalPlanRepository(store);
    const a = await repo.save(titled("A"));
    store.setItem(
      PLANS_INDEX_KEY,
      JSON.stringify([{ id: a.id, title: "A", last_updated: a.last_updated, deletion_scheduled_at: "2020-01-01T00:00:00.000Z" }]),
    );
    const plans = await repo.list();
    expect(plans.map((p) => p.id)).toEqual([a.id]);
    expect(store.getItem(planKey(a.id!))).not.toBeNull();
    expect(JSON.parse(store.values.get(PLANS_INDEX_KEY)!)[0].deletion_scheduled_at).toBeNull();
  });

  it("does not purge a damaged plan", async () => {
    const store = storage();
    const repo = new LocalPlanRepository(store);
    const a = await repo.save(titled("A"));
    store.setItem(planKey(a.id!), "broken");
    store.setItem(
      PLANS_INDEX_KEY,
      JSON.stringify([{ id: a.id, title: "A", last_updated: a.last_updated, deletion_scheduled_at: "2020-01-01T00:00:00.000Z" }]),
    );
    await repo.list();
    expect(store.getItem(planKey(a.id!))).toBe("broken");
  });
});
