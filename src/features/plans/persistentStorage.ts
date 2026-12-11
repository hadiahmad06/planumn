/**
 * Hadi's Claude, 2026-12-11. Asks the browser to keep plans saved in it (`navigator.storage.persist()`),
 * silently: only when the permission isn't one that would show a prompt (Firefox asks, Chrome decides on
 * its own), so nothing ever appears on screen. Tried once per browser, after the first plan is saved.
 * Everything is feature-checked and every failure is swallowed: this is a best-effort nicety.
 */
export const PERSIST_TRIED_KEY = "planumn:persist-tried:v1";

type Store = Pick<Storage, "getItem" | "setItem">;

export function requestPersistentStorage(
  flags: Store,
  nav: Navigator | undefined = typeof navigator === "undefined" ? undefined : navigator,
): Promise<boolean> {
  return (async () => {
    try {
      if (flags.getItem(PERSIST_TRIED_KEY)) return false;
      if (!nav?.storage?.persist || !nav.permissions?.query) return false;
      flags.setItem(PERSIST_TRIED_KEY, "1");
      const status = await nav.permissions.query({ name: "persistent-storage" as PermissionName });
      if (status.state === "prompt") return false;
      return await nav.storage.persist();
    } catch {
      return false;
    }
  })();
}
