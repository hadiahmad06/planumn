import type { Plan } from "@/domain/plan";
import { isPlan } from "./validation";
import { LocalPlanRepository, localPlanPath } from "./localRepository";
import { markToastPending } from "./cues";

/**
 * Hadi's Claude, 2026-12-11. Plan files: `.planumn.json` holds the same plan JSON the browser stores,
 * minus anything that ties it to a place (id, owner, viewers, recycle-bin date). Opening one always
 * makes a NEW browser plan.
 */
export const PLAN_FILE_EXTENSION = ".planumn.json";
/** A plan is a few KB; anything this large is not a plan file. */
export const MAX_PLAN_FILE_BYTES = 2_000_000;

export function planFileName(title: string) {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return `planumn-${slug || "plan"}${PLAN_FILE_EXTENSION}`;
}

export function serializePlan(plan: Plan): string {
  const portable: Plan = { ...plan, id: null, user_id: null, can_view: [], deletion_scheduled_at: null };
  return JSON.stringify(portable, null, 2);
}

export class PlanFileError extends Error {}

/** Parse and validate a plan file's text. Throws PlanFileError with a message fit to show. */
export function parsePlanFile(text: string): Plan {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PlanFileError("That file is not a Planumn plan file.");
  }
  if (!isPlan(value)) throw new PlanFileError("That file is not a valid Planumn plan file, so it was not opened.");
  return { ...value, id: null, user_id: null, can_view: [], deletion_scheduled_at: null };
}

export function downloadPlanFile(plan: Plan) {
  const url = URL.createObjectURL(new Blob([serializePlan(plan)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = planFileName(plan.title);
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Read a chosen file, save it as a new browser plan and return its URL path. */
export async function openPlanFile(file: File): Promise<string> {
  if (file.size > MAX_PLAN_FILE_BYTES) throw new PlanFileError("That file is too large to be a plan file.");
  const plan = parsePlanFile(await file.text());
  const saved = await new LocalPlanRepository(window.localStorage).save(plan);
  markToastPending(saved.id!, window.localStorage);
  return localPlanPath(saved.id!);
}
