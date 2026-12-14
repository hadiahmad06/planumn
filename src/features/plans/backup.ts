import type { PlanRepository } from "@/contracts/plan-repository";
import { plural } from "@/domain/plural";
import type { Plan } from "@/domain/plan";
import { isLocalPlanId } from "./localRepository";

/**
 * Hadi's Claude, 2026-12-11. Back up a plan saved in the browser to the signed-in account
 * (docs/agent/local-plans-design.md, "Signing in"). The order is the whole point:
 *   1. insert into the account (a new cloud id; the server sets the owner);
 *   2. only after that succeeds, remove the browser copy, if it is still there.
 * A failure at step 1 leaves the browser copy untouched. Nothing here deletes a plan before its copy exists.
 * Clicking twice, or in two tabs, never uploads twice: an in-flight flag in this tab plus a short lock in
 * localStorage for other tabs.
 */

/** The browser side: the plan contract plus removing a plan without the recycle bin. */
export type BrowserSide = PlanRepository & { remove(id: string): Promise<void> };
type LockStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Why the browser copy was kept after the plan reached the account: newer edits didn't upload, or removal failed. */
export type BackupProblem = "edits" | "remove";
export type BackupOutcome =
  | { kind: "done"; cloud: Plan; removed: boolean; problem?: BackupProblem }
  | { kind: "skipped"; reason: "in-progress" | "gone" };

/** Shown whenever a backup fails: the plan was not lost. */
export const BACKUP_FAILED = "Couldn't back up. Your plan is still saved in your browser.";
export function backupProblemMessage(problem: BackupProblem | undefined): string {
  return problem === "edits"
    ? "Backed up to your account, but your latest edits couldn't be uploaded. Your plan is still saved in your browser. Try again."
    : "Backed up to your account, but its copy in your browser couldn't be removed. Check My Plans.";
}

const inFlight = new Set<string>();
/** Browser plans already moved to the account in this tab: nothing may write them back (see Autosave). */
const retired = new Set<string>();
export const isRetired = (id: string | null | undefined) => !!id && retired.has(id);

/**
 * Browser id -> account id, recorded as soon as the insert succeeds and before any other step. A retry
 * (after a failed follow-up or removal) then updates that account plan instead of inserting a second one.
 * Also kept in memory in case storage is unusable.
 */
export const LINKS_KEY = "planumn:backed-up:v1";
const memoryLinks = new Map<string, string>();
function readLinks(s: LockStore | undefined): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(s?.getItem(LINKS_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function getLink(id: string, s: LockStore | undefined): string | undefined {
  const stored = readLinks(s)[id];
  return typeof stored === "string" ? stored : memoryLinks.get(id);
}
function setLink(id: string, cloudId: string, s: LockStore | undefined) {
  memoryLinks.set(id, cloudId);
  try {
    s?.setItem(LINKS_KEY, JSON.stringify({ ...readLinks(s), [id]: cloudId }));
  } catch {
    /* The in-memory link still guards retries in this tab. */
  }
}
function clearLink(id: string, s: LockStore | undefined) {
  memoryLinks.delete(id);
  try {
    const links = readLinks(s);
    delete links[id];
    if (Object.keys(links).length) s?.setItem(LINKS_KEY, JSON.stringify(links));
    else s?.removeItem(LINKS_KEY);
  } catch {
    /* A leftover link only makes a later retry update instead of insert. */
  }
}
/** A lock older than this is a dead tab's, and is taken over. */
export const LOCK_MS = 60_000;
export const lockKey = (id: string) => `planumn:backup-lock:${id}`;

/** What goes to the account: everything the student made, none of the browser-only identity. */
export function planForAccount(plan: Plan): Plan {
  return structuredClone({ ...plan, id: null, user_id: null, can_view: [], deletion_scheduled_at: null });
}

function claim(id: string, locks: LockStore | undefined, now: number): string | null {
  const token = `${now}:${Math.random().toString(36).slice(2)}`;
  if (!locks) return token;
  try {
    const held = Number(locks.getItem(lockKey(id))?.split(":")[0]);
    if (Number.isFinite(held) && held > now - LOCK_MS) return null;
    locks.setItem(lockKey(id), token);
    // Two tabs can both write; the last write wins, and only that tab keeps going.
    return locks.getItem(lockKey(id)) === token ? token : null;
  } catch {
    return token; // Storage unusable: the in-tab flag still guards double clicks.
  }
}
function release(id: string, token: string, locks: LockStore | undefined) {
  try {
    if (locks?.getItem(lockKey(id)) === token) locks.removeItem(lockKey(id));
  } catch {
    /* A stale lock expires on its own. */
  }
}

export interface BackupDeps {
  browser: BrowserSide;
  cloud: PlanRepository;
  /** localStorage, for the cross-tab lock. */
  locks?: LockStore;
  now?: () => number;
}

/**
 * `source` is the plan as the editor holds it (it can be ahead of what was last saved in the browser);
 * the stored copy must still exist and not be in the recycle bin, or nothing is uploaded.
 * Throws if the upload fails; the browser copy is then untouched.
 */
export async function backUpPlan(
  id: string,
  deps: BackupDeps,
  source?: Plan,
  /** The editor's plan right now. If the student edited during the upload, those edits follow before the browser copy goes. */
  latest?: () => Plan | null | undefined,
): Promise<BackupOutcome> {
  if (!isLocalPlanId(id)) throw new Error("Only plans saved in your browser can be backed up this way.");
  if (inFlight.has(id)) return { kind: "skipped", reason: "in-progress" };
  inFlight.add(id);
  let token: string | null = null;
  try {
    token = claim(id, deps.locks, (deps.now ?? Date.now)());
    if (!token) return { kind: "skipped", reason: "in-progress" };
    const stored = await deps.browser.get(id);
    if (!stored || stored.deletion_scheduled_at) return { kind: "skipped", reason: "gone" };
    const start = source ?? stored;
    let cloud: Plan | null = null;
    const linked = getLink(id, deps.locks);
    if (linked) {
      // An earlier attempt already inserted this plan: update that account plan, never insert again.
      try {
        cloud = await deps.cloud.save({ ...planForAccount(start), id: linked });
      } catch (e) {
        if ((e as { status?: number })?.status !== 404) throw e;
        clearLink(id, deps.locks); // The account plan is gone (deleted or in the recycle bin): start over.
      }
    }
    if (!cloud) {
      cloud = await deps.cloud.save(planForAccount(start));
      if (!cloud.id) throw new Error("The plan was uploaded but could not be opened. Check My Plans before retrying.");
      setLink(id, cloud.id, deps.locks); // Before anything else can fail.
    }
    const newer = latest?.();
    if (newer && newer !== start) {
      try {
        cloud = await deps.cloud.save({ ...planForAccount(newer), id: cloud.id, user_id: cloud.user_id, created_at: cloud.created_at });
      } catch {
        // The account has the plan as of the click; the newer edits live only in the browser, so keep that copy.
        return { kind: "done", cloud, removed: false, problem: "edits" };
      }
    }
    // Only now does the browser copy go, and only if it is still there (another tab may have removed it).
    let removed = false;
    try {
      if (await deps.browser.get(id)) {
        await deps.browser.remove(id);
        removed = true;
      }
      retired.add(id);
      clearLink(id, deps.locks);
    } catch {
      return { kind: "done", cloud, removed: false, problem: "remove" };
    }
    return { kind: "done", cloud, removed };
  } finally {
    inFlight.delete(id);
    if (token) release(id, token, deps.locks);
  }
}

export interface BackupAllResult {
  backedUp: number;
  skipped: number;
  failed: { id: string; message: string }[];
  /** Account ids of the plans that moved, in order. */
  cloudIds: string[];
}

/** One at a time, in order. A failure keeps that plan in the browser and moves on to the next. */
export async function backUpAll(
  ids: string[],
  deps: BackupDeps,
  onProgress?: (done: number, total: number) => void,
): Promise<BackupAllResult> {
  const result: BackupAllResult = { backedUp: 0, skipped: 0, failed: [], cloudIds: [] };
  for (const [i, id] of ids.entries()) {
    onProgress?.(i + 1, ids.length);
    try {
      const outcome = await backUpPlan(id, deps);
      if (outcome.kind === "skipped") result.skipped += 1;
      else if (outcome.problem) result.failed.push({ id, message: backupProblemMessage(outcome.problem) });
      else {
        result.backedUp += 1;
        if (outcome.cloud.id) result.cloudIds.push(outcome.cloud.id);
      }
    } catch (e) {
      result.failed.push({ id, message: e instanceof Error ? e.message : "The plan could not be backed up." });
    }
  }
  return result;
}

/** "Backed up 2 plans." / "Backed up 2 of 3 plans. 1 couldn't be backed up and is still saved in your browser." */
export function backupSummary(r: BackupAllResult): string {
  const total = r.backedUp + r.failed.length;
  const plans = (n: number) => plural(n, "plan");
  if (!r.failed.length) return r.backedUp ? `Backed up ${plans(r.backedUp)} to your account.` : "Nothing needed backing up.";
  return `${r.backedUp ? `Backed up ${r.backedUp} of ${plans(total)}. ` : ""}${r.failed.length} couldn't be backed up and ${r.failed.length === 1 ? "is" : "are"} still saved in your browser.`;
}
