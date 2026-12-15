import type { MouseEvent, ReactNode, Ref } from "react";
import { cn } from "@/components/ui/cn";

/**
 * The semester box: tinted panel, header (name, kind chip, credits) and the course list. Presentational only,
 * so the editor's `SemesterColumn` (drop target, menus, dialogs) and the read-only home page preview render
 * the same markup. Written by Hadi's Claude.
 */
export function SemesterFrame({
  label,
  heading,
  kindLabel,
  credits,
  badge,
  menu,
  state = "idle",
  sectionRef,
  variant = "term",
  intro,
  onSelect,
  children,
}: {
  /** Accessible name of the section (the term). */
  label: string;
  /** Content of the <h3>: the term name, or the button that selects the term. */
  heading: ReactNode;
  kindLabel?: string | null;
  /** Formatted credit total, e.g. "12". */
  credits: string;
  /** Workload pill, before the credits. */
  badge?: ReactNode;
  /** Options menu trigger, after the credits. */
  menu?: ReactNode;
  state?: "idle" | "selected" | "over";
  sectionRef?: Ref<HTMLElement>;
  /** "prior": the full-width prior-credit card (dashed, accent-tinted, no minimum height). */
  variant?: "term" | "prior";
  /** Short explanation under the header. */
  intro?: ReactNode;
  /** Makes the whole box a click target (the editor selects the semester); adds a hover tint and pointer cursor. */
  onSelect?: (e: MouseEvent<HTMLElement>) => void;
  /** The course list (<ul>) and any dialogs. */
  children: ReactNode;
}) {
  return (
    <section
      ref={sectionRef}
      aria-label={label}
      // A mouse shortcut only: the title button in the header stays the keyboard / screen-reader control.
      onClick={onSelect}
      className={cn(
        "@container flex min-w-0 flex-col rounded-card border p-2 transition-colors motion-reduce:transition-none",
        onSelect && "cursor-pointer",
        variant === "prior" ? "bg-accent-soft/30" : "min-h-40 bg-sunken/60",
        state === "over"
          ? "border-accent bg-accent-soft/60"
          : state === "selected"
            ? "border-accent"
            : variant === "prior"
              ? cn("border-dashed border-accent/40", onSelect && "hover:border-accent/70 hover:bg-accent-soft/50")
              : cn("border-transparent", onSelect && "hover:border-border-strong hover:bg-sunken"),
      )}
    >
      {/* pointer-coarse:gap-y-2.5: when the header wraps (narrow columns) the 44px tap area of the options button (6px past its 4px overhang) must stay clear of the row above. pointer-coarse:min-h-[30px]: the 44px hit areas of Select and the workload pill then reach 7px past this row, inside the section padding and the margin below, so they cover no neighbour. */}
      <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pointer-coarse:min-h-[30px] pointer-coarse:gap-y-2.5">
        <h3>{heading}</h3>
        {kindLabel && (
          <span className="rounded-full bg-accent-soft px-1.5 py-px text-xs font-medium text-accent" title={`${label}: ${kindLabel}`}>
            {kindLabel}
          </span>
        )}
        {/* The workload pill drops to its own line when the column is narrow (tablet grid), keeping credits and menu beside the name. */}
        {badge && <span className="ml-auto @max-[249px]:order-last @max-[249px]:basis-full @max-[249px]:text-right">{badge}</span>}
        <span className={cn("flex shrink-0 items-center gap-2 @max-[249px]:ml-auto", !badge && "ml-auto")}>
          <span className="text-xs whitespace-nowrap text-text-secondary">{credits} cr</span>
          {menu}
        </span>
      </header>
      {intro}
      {children}
    </section>
  );
}
