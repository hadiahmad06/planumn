"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { plannedCourseIds, type Plan } from "@/domain/plan";
import { useCourses } from "@/features/catalog/courseCache";
import { Button } from "@/components/ui/Button";
import { CopyIcon, PencilIcon, TrashIcon, UndoIcon, UploadIcon } from "@/components/ui/icons";
import { SharePlanButton } from "@/features/sharing/SharePlanButton";
import { planListSummary } from "./summary";
import { isLocalPlanId, localPlanPath } from "./localRepository";

/** Written by Michael's Codex (extracted from MyPlans by Hadi's Claude, 2026-12-11 so browser plans share the row). */
export function PlanRow({
  plan,
  busy,
  onSave,
  onAction,
  onDuplicate,
  onBackUp,
  backUpLabel,
  note,
}: {
  plan: Plan;
  busy: boolean;
  onSave: (p: Plan) => void;
  onAction: (p: Plan, action: "delete" | "recover" | "permanent") => void;
  /** Shown only where a row can be copied in place (plans saved in the browser). */
  onDuplicate?: (p: Plan) => void;
  /** Signed in, a plan saved in the browser can be uploaded to the account. */
  onBackUp?: (p: Plan) => void;
  /** The backup button's text while it works ("Backing up…"); the button is disabled meanwhile. */
  backUpLabel?: string;
  /** An inline status or error for this row. */
  note?: { kind: "error" | "status"; text: string };
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(plan.title);
  const courses = useCourses(plannedCourseIds(plan));
  const { courseEntries, placeholderSlots, minimumCredits, creditsReady } =
    planListSummary(plan, courses);
  function rename(event: FormEvent) {
    event.preventDefault();
    onSave({ ...plan, title: title.trim() });
    setRenaming(false);
  }
  return (
    <li data-plan-row={plan.id ?? undefined} className="border-b border-border py-5 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-[1_1_26rem]">
          {renaming ? (
            <form onSubmit={rename} className="flex flex-wrap gap-2">
              <label className="sr-only" htmlFor={`title-${plan.id}`}>
                Plan title
              </label>
              <input
                id={`title-${plan.id}`}
                autoFocus
                maxLength={300}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="min-h-8 rounded-row border border-border-strong bg-surface px-3 py-1 focus-visible:outline-2 focus-visible:outline-accent"
              />
              <Button type="submit" size="sm" disabled={busy}>
                Save name
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setRenaming(false)}
              >
                Cancel
              </Button>
            </form>
          ) : plan.deletion_scheduled_at ? (
            <h2 className="text-lg font-medium">
              {plan.title || "Untitled plan"}
            </h2>
          ) : (
            <Link
              className="text-lg font-medium text-accent hover:underline"
              href={plan.id && isLocalPlanId(plan.id) ? localPlanPath(plan.id) : `/plan/${plan.id}`}
            >
              {plan.title || "Untitled plan"}
            </Link>
          )}
          <p className="mt-1 text-sm text-text-secondary">
            {courseEntries} course {courseEntries === 1 ? "entry" : "entries"}
            {placeholderSlots > 0 &&
              ` · ${placeholderSlots} placeholder ${placeholderSlots === 1 ? "slot" : "slots"}`}
            {" · "}
            {creditsReady
              ? `${minimumCredits} scheduled minimum credits`
              : "Loading credits…"}
          </p>
          {note && (
            <p role={note.kind === "error" ? "alert" : "status"} className={`mt-2 text-sm ${note.kind === "error" ? "text-danger" : "text-text-secondary"}`}>
              {note.text}
            </p>
          )}
          <p className="mt-1 text-xs text-text-secondary">
            {plan.deletion_scheduled_at
              ? `Recovery ends ${new Date(plan.deletion_scheduled_at).toLocaleDateString()}`
              : `Updated ${new Date(plan.last_updated).toLocaleDateString()}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plan.deletion_scheduled_at ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={<UndoIcon />}
                disabled={busy}
                onClick={() => onAction(plan, "recover")}
              >
                Recover
              </Button>
              <Button
                size="sm"
                variant="danger"
                icon={<TrashIcon />}
                disabled={busy}
                onClick={() => onAction(plan, "permanent")}
              >
                Delete forever
              </Button>
            </>
          ) : (
            <>
              {onBackUp && (
                <Button
                  size="sm"
                  icon={<UploadIcon />}
                  disabled={busy || backUpLabel !== undefined}
                  onClick={() => onBackUp(plan)}
                >
                  {backUpLabel ?? "Back up to your account"}
                </Button>
              )}
              <SharePlanButton plan={plan} disabled={busy} />
              <Button
                size="sm"
                variant="secondary"
                icon={<PencilIcon />}
                disabled={busy}
                onClick={() => {
                  setTitle(plan.title);
                  setRenaming(true);
                }}
              >
                Rename
              </Button>
              {onDuplicate && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<CopyIcon />}
                  disabled={busy}
                  onClick={() => onDuplicate(plan)}
                >
                  Duplicate
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                icon={<TrashIcon />}
                disabled={busy}
                onClick={() => onAction(plan, "delete")}
              >
                Move to bin
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
