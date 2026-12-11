import { describe, expect, it, vi } from "vitest";
import { PERSIST_TRIED_KEY, requestPersistentStorage } from "./persistentStorage";

function flags() {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) };
}
const nav = (state: string, persist = vi.fn(async () => true)) =>
  ({ storage: { persist }, permissions: { query: vi.fn(async () => ({ state })) } }) as unknown as Navigator;

describe("requestPersistentStorage", () => {
  it("asks silently when the permission is not 'prompt'", async () => {
    const n = nav("granted");
    expect(await requestPersistentStorage(flags(), n)).toBe(true);
    expect(n.storage.persist).toHaveBeenCalledOnce();
    const denied = nav("denied");
    await requestPersistentStorage(flags(), denied);
    expect(denied.storage.persist).toHaveBeenCalledOnce();
  });
  it("never calls persist() when it would prompt (Firefox)", async () => {
    const n = nav("prompt");
    expect(await requestPersistentStorage(flags(), n)).toBe(false);
    expect(n.storage.persist).not.toHaveBeenCalled();
  });
  it("tries once per browser", async () => {
    const f = flags();
    const n = nav("granted");
    await requestPersistentStorage(f, n);
    await requestPersistentStorage(f, n);
    expect(n.storage.persist).toHaveBeenCalledOnce();
    expect(f.getItem(PERSIST_TRIED_KEY)).toBe("1");
  });
  it("tolerates missing APIs and throwing ones", async () => {
    expect(await requestPersistentStorage(flags(), {} as Navigator)).toBe(false);
    expect(await requestPersistentStorage(flags(), undefined)).toBe(false);
    const throwing = { storage: { persist: async () => true }, permissions: { query: async () => Promise.reject(new Error("no")) } } as unknown as Navigator;
    expect(await requestPersistentStorage(flags(), throwing)).toBe(false);
    const brokenFlags = { getItem: () => { throw new Error("x"); }, setItem: () => {} };
    expect(await requestPersistentStorage(brokenFlags, nav("granted"))).toBe(false);
  });
});
