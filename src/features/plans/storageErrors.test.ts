import { describe, expect, it } from "vitest";
import { createEmptyPlan } from "@/domain/plan";
import { LocalPlanRepository, PLANS_INDEX_KEY, planKey } from "./localRepository";
import {
  STORAGE_FAILED_MESSAGE,
  STORAGE_FULL_MESSAGE,
  friendlyStorageError,
  isQuotaError,
} from "./storageErrors";

const quota = () => new DOMException("Setting the value of 'planumn:plan:local-x' exceeded the quota.", "QuotaExceededError");

describe("friendlyStorageError", () => {
  it("recognizes quota errors by name, code and message", () => {
    expect(isQuotaError(quota())).toBe(true);
    expect(isQuotaError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError(new Error("Quota exceeded"))).toBe(true);
    expect(isQuotaError(new Error("SecurityError: denied"))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });
  it("maps quota errors to the storage-full text and everything else to a generic one", () => {
    expect(friendlyStorageError(quota()).message).toBe(STORAGE_FULL_MESSAGE);
    expect(friendlyStorageError(new DOMException("denied", "SecurityError")).message).toBe(STORAGE_FAILED_MESSAGE);
    expect(friendlyStorageError("weird").message).toBe(STORAGE_FAILED_MESSAGE);
  });
  it("never shows internal key names or says 'this device'", () => {
    for (const m of [STORAGE_FULL_MESSAGE, STORAGE_FAILED_MESSAGE, friendlyStorageError(quota()).message]) {
      expect(m).not.toMatch(/planumn:|setItem|this device/i);
    }
  });
});

function storage(limit = Infinity) {
  const values = new Map<string, string>();
  const size = () => [...values.values()].reduce((n, v) => n + v.length, 0);
  return {
    values,
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (size() - (values.get(k)?.length ?? 0) + v.length > limit) throw quota();
      values.set(k, v);
    },
    removeItem: (k: string) => void values.delete(k),
  } as unknown as Storage & { values: Map<string, string> };
}

describe("LocalPlanRepository when storage is full", () => {
  it("throws the friendly text, and a failed index write leaves the plan as it was", async () => {
    const store = storage();
    const repo = new LocalPlanRepository(store);
    const saved = await repo.save({ ...createEmptyPlan(), title: "A" });
    const used = [...store.values.values()].reduce((n, v) => n + v.length, 0);
    // Room for the plan key's rewrite but not for the bigger index.
    const tight = storage(used + 5);
    for (const [k, v] of store.values) tight.values.set(k, v);
    const tightRepo = new LocalPlanRepository(tight);
    const before = tight.getItem(planKey(saved.id!));
    await expect(tightRepo.softDelete(saved.id!)).rejects.toThrow();
    expect(tight.getItem(planKey(saved.id!))).toBe(before);
    expect((await tightRepo.list())[0].deletion_scheduled_at).toBeNull();
    expect(tight.getItem(PLANS_INDEX_KEY)).not.toBeNull();
  });
  it("save() rejects with the friendly text", async () => {
    const repo = new LocalPlanRepository(storage(10));
    await expect(repo.save(createEmptyPlan())).rejects.toThrow(STORAGE_FULL_MESSAGE);
  });
});
