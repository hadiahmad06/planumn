/**
 * Hadi's Claude, 2026-12-11. Storage behind the "not backed up" cues for plans saved in the browser:
 * the once-per-new-plan toast and the editor banner (design: docs/agent/local-plans-design.md).
 * Every function takes the storages so tests can pass fakes; each tolerates storage that throws
 * (private modes), in which case a cue simply shows again rather than breaking the page.
 */
import { LOCAL_ID_PREFIX, PLANS_INDEX_KEY } from "./localRepository";

/** localStorage: "Don't show this again" for the banner, on every browser plan. */
export const BANNER_OFF_KEY = "planumn:banner-off:v1";
/** sessionStorage prefix: the banner's × for one plan until the tab closes. */
export const BANNER_CLOSED_PREFIX = "planumn:banner-closed:";
/** localStorage: ids of new browser plans whose toast has not been shown yet. */
export const TOAST_PENDING_KEY = "planumn:toast-pending:v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function bannerHidden(id: string, local: Store, session: Store): boolean {
  try {
    return local.getItem(BANNER_OFF_KEY) === "1" || session.getItem(BANNER_CLOSED_PREFIX + id) === "1";
  } catch {
    return false;
  }
}
/** × : hide the banner for this plan until the next visit. */
export function closeBannerForVisit(id: string, session: Store) {
  try {
    session.setItem(BANNER_CLOSED_PREFIX + id, "1");
  } catch {
    /* The banner still closes for this page view. */
  }
}
/** "Don't show this again": hide the banner on every browser plan in this browser. */
export function turnBannerOff(local: Store) {
  try {
    local.setItem(BANNER_OFF_KEY, "1");
  } catch {
    /* The banner still closes for this page view. */
  }
}

function pendingIds(local: Store): string[] {
  try {
    const parsed: unknown = JSON.parse(local.getItem(TOAST_PENDING_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}
/** A new browser plan was saved: its toast is due the next time its editor opens. */
export function markToastPending(id: string, local: Store) {
  try {
    const ids = pendingIds(local);
    if (!ids.includes(id)) local.setItem(TOAST_PENDING_KEY, JSON.stringify([...ids, id].slice(-50)));
  } catch {
    /* No toast; nothing else depends on it. */
  }
}
/** True once per marked plan: the toast shows at most one time, and not again on reload. */
export function takeToastPending(id: string, local: Store): boolean {
  const ids = pendingIds(local);
  if (!ids.includes(id)) return false;
  try {
    const rest = ids.filter((x) => x !== id);
    if (rest.length) local.setItem(TOAST_PENDING_KEY, JSON.stringify(rest));
    else local.removeItem(TOAST_PENDING_KEY);
  } catch {
    /* Showing it again after a failed write beats losing the cue. */
  }
  return true;
}

/** How many plans (not in the recycle bin) this browser holds, read straight from the index. */
export function browserPlanCount(local: Store): number {
  try {
    const parsed: unknown = JSON.parse(local.getItem(PLANS_INDEX_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return 0;
    return parsed.filter(
      (e) => e && typeof e.id === "string" && e.id.startsWith(LOCAL_ID_PREFIX) && !e.deletion_scheduled_at,
    ).length;
  } catch {
    return 0;
  }
}
