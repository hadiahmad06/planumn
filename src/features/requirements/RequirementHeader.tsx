import type { ReactNode } from "react";
import { ProgressRing } from "@/components/ui/ProgressRing";

/**
 * The header row of a requirement in the rail: progress ring, name, x/y. Presentational only (no hooks), so the
 * home page preview can render it on the server; `RequirementItem` adds the toggle handlers and the ⚠ N tip.
 * Written by Hadi's Claude (split out of RequirementItem.tsx).
 */
export function RequirementHeader({
  name,
  filled,
  units,
  open = false,
  onToggle,
  badge,
}: {
  name: string;
  filled: number;
  units: number;
  open?: boolean;
  /** Omit for a read-only row. */
  onToggle?: () => void;
  /** The ⚠ N tip (L16): its own button, so it sits beside the toggle, not inside it. */
  badge?: ReactNode;
}) {
  return (
    <div className="flex w-full items-center">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-2.5 pl-3 text-left">
        <ProgressRing value={filled} total={units} />
        <span className="min-w-0 flex-1 font-medium">{name}</span>
      </button>
      {badge}
      {/* The count stays part of the toggle's hit area (a second, keyboard-skipped target; the first button carries the state). */}
      <button type="button" tabIndex={-1} aria-hidden onClick={onToggle} className="shrink-0 self-stretch py-2.5 pr-3 pl-2.5 text-micro text-text-secondary">
        {filled}/{units}
      </button>
    </div>
  );
}
