import type { Plan } from "@/domain/plan";
import type { PlanRepository } from "@/contracts/plan-repository";
import { isPlan } from "./validation";
import { requestPersistentStorage } from "./persistentStorage";
import { guardWrite } from "./storageErrors";

/** Legacy single-autosave key (migrated into the first browser plan) and the 2025 `plan` key. */
export const AUTOSAVE_KEY = "planumn:autosave:v1";
const LEGACY_2025_KEY = "plan";
/** Index of browser plans: `[{ id, title, last_updated, deletion_scheduled_at }]`. */
export const PLANS_INDEX_KEY = "planumn:plans:v1";
const PLAN_KEY_PREFIX = "planumn:plan:";
export const LOCAL_ID_PREFIX = "local-";
const RECYCLE_DAYS = 30;

export const planKey = (id: string) => PLAN_KEY_PREFIX + id;
export const isLocalPlanId = (id: string | null | undefined): id is string =>
  typeof id === "string" && id.startsWith(LOCAL_ID_PREFIX);
/** The URL carries the bare uuid, so "local" isn't doubled in /plan/local/<uuid>. */
export const localPlanPath = (id: string) =>
  `/plan/local/${encodeURIComponent(id.slice(LOCAL_ID_PREFIX.length))}`;
export const localIdFromUrl = (uuid: string) => LOCAL_ID_PREFIX + uuid;

export interface LocalIndexEntry {
  id: string;
  title: string;
  last_updated: string;
  deletion_scheduled_at: string | null;
}

function isEntry(value: unknown): value is LocalIndexEntry {
  const e = value as LocalIndexEntry;
  return (
    !!e &&
    typeof e === "object" &&
    isLocalPlanId(e.id) &&
    typeof e.title === "string" &&
    typeof e.last_updated === "string" &&
    (e.deletion_scheduled_at === null || typeof e.deletion_scheduled_at === "string")
  );
}

/**
 * Plans saved in the browser (internally "device plans"): an index plus one key per plan.
 * Written by Michael's Codex; multi-plan rewrite by Hadi's Claude, 2026-12-11.
 * Storage failures propagate; never claim a failed save succeeded.
 */
export class LocalPlanRepository implements PlanRepository {
  constructor(private storage: Storage) {}

  private readIndex(): LocalIndexEntry[] {
    const raw = this.storage.getItem(PLANS_INDEX_KEY);
    if (!raw) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("This browser's plan list could not be read. Your stored plans have been kept.");
    }
    if (!Array.isArray(parsed))
      throw new Error("This browser's plan list could not be read. Your stored plans have been kept.");
    return parsed.filter(isEntry);
  }

  private writeIndex(entries: LocalIndexEntry[]) {
    guardWrite(() => this.storage.setItem(PLANS_INDEX_KEY, JSON.stringify(entries)));
  }

  private entryOf(plan: Plan): LocalIndexEntry {
    return {
      id: plan.id!,
      title: plan.title,
      last_updated: plan.last_updated,
      deletion_scheduled_at: plan.deletion_scheduled_at,
    };
  }

  private put(plan: Plan) {
    const key = planKey(plan.id!);
    const previous = this.storage.getItem(key);
    guardWrite(() => this.storage.setItem(key, JSON.stringify(plan)));
    try {
      const entries = this.readIndex().filter((e) => e.id !== plan.id);
      this.writeIndex([this.entryOf(plan), ...entries]);
    } catch (e) {
      // The index write failed (storage full): put the plan back as it was, so nothing looks half-changed.
      try {
        if (previous === null) this.storage.removeItem(key);
        else this.storage.setItem(key, previous);
      } catch {
        /* Best effort. */
      }
      throw e;
    }
  }

  /**
   * An old single autosave (or the 2025 `plan` key) becomes a browser plan with a fixed id, keeping its
   * title and contents. The old key goes only after the new writes succeeded; an unreadable one is left alone.
   */
  private migrate() {
    for (const [key, id] of [
      [AUTOSAVE_KEY, `${LOCAL_ID_PREFIX}00000000-0000-4000-8000-000000000001`],
      [LEGACY_2025_KEY, `${LOCAL_ID_PREFIX}00000000-0000-4000-8000-000000000002`],
    ] as const) {
      const raw = this.storage.getItem(key);
      if (!raw) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!isPlan(parsed)) continue;
      // A fixed id makes two tabs migrating at once write the same plan, not two.
      let existing: Plan | null = null;
      try {
        existing = this.readPlan(id);
      } catch {
        continue; // A damaged plan is already there: leave both keys alone.
      }
      if (existing === null) this.put({ ...parsed, id, user_id: null, can_view: [] });
      // The plan key may be there while the index lost it (a tab died between the two writes): re-add it.
      else if (!this.readIndex().some((e) => e.id === id)) this.writeIndex([this.entryOf(existing), ...this.readIndex()]);
      // Drop the old key only once both the plan and its index entry are confirmed.
      if (this.storage.getItem(planKey(id)) !== null && this.readIndex().some((e) => e.id === id))
        this.storage.removeItem(key);
    }
  }

  private readPlan(id: string): Plan | null {
    const raw = this.storage.getItem(planKey(id));
    if (!raw) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (!isPlan(parsed))
      throw new Error("This plan could not be read from your browser. Your stored copy has been kept.");
    return { ...parsed, id, user_id: null, can_view: [] };
  }

  async list(): Promise<Plan[]> {
    this.migrate();
    const now = Date.now();
    let entries = this.readIndex();
    const expired = entries.filter(
      (e) => e.deletion_scheduled_at && Date.parse(e.deletion_scheduled_at) <= now,
    );
    if (expired.length) {
      // The index entry can be stale (another tab recovered the plan): purge only what the plan itself says is expired.
      const purge: LocalIndexEntry[] = [];
      const repaired = new Map<string, LocalIndexEntry>();
      for (const e of expired) {
        let plan: Plan | null = null;
        try {
          plan = this.readPlan(e.id);
        } catch {
          continue; // Damaged: keep it.
        }
        if (!plan) purge.push(e);
        else if (plan.deletion_scheduled_at && Date.parse(plan.deletion_scheduled_at) <= now) purge.push(e);
        else repaired.set(e.id, this.entryOf(plan));
      }
      entries = entries.filter((e) => !purge.includes(e)).map((e) => repaired.get(e.id) ?? e);
      this.writeIndex(entries);
      for (const e of purge) this.storage.removeItem(planKey(e.id));
    }
    const plans: Plan[] = [];
    for (const e of entries) {
      try {
        const plan = this.readPlan(e.id);
        if (plan) plans.push(plan);
      } catch {
        /* A damaged plan stays in storage; the rest of the list still opens. */
      }
    }
    return plans.sort((a, b) => Date.parse(b.last_updated) - Date.parse(a.last_updated));
  }

  async get(id: string): Promise<Plan | null> {
    this.migrate();
    return isLocalPlanId(id) ? this.readPlan(id) : null;
  }

  async save(plan: Plan): Promise<Plan> {
    this.migrate();
    const id = isLocalPlanId(plan.id) ? plan.id : LOCAL_ID_PREFIX + crypto.randomUUID();
    const local: Plan = {
      ...plan,
      id,
      user_id: null,
      can_view: [],
      last_updated: new Date().toISOString(),
    };
    if (!isPlan(local)) throw new Error("The plan could not be saved.");
    this.put(local);
    requestPersistentStorage(this.storage); // silent, once per browser, never prompts
    return local;
  }

  private async schedule(id: string, deletion: string | null) {
    const plan = this.readPlan(id);
    if (!plan) return;
    this.put({ ...plan, deletion_scheduled_at: deletion });
  }
  async softDelete(id: string) {
    await this.schedule(id, new Date(Date.now() + RECYCLE_DAYS * 86400000).toISOString());
  }
  async recover(id: string) {
    await this.schedule(id, null);
  }
  /**
   * Removes a plan from the browser without the recycle bin. Only for a plan that was just backed up to
   * the account (`backup.ts`): the cloud copy is the one that remains.
   */
  async remove(id: string) {
    this.storage.removeItem(planKey(id));
    this.writeIndex(this.readIndex().filter((e) => e.id !== id));
  }
  /** Only a plan already in the recycle bin can be removed for good; anything else is refused and kept. */
  async hardDelete(id: string) {
    const plan = this.readPlan(id); // throws for a damaged plan: keep it
    if (plan && !plan.deletion_scheduled_at)
      throw new Error("Move this plan to the recycle bin before deleting it permanently.");
    this.storage.removeItem(planKey(id));
    this.writeIndex(this.readIndex().filter((e) => e.id !== id));
  }
}
