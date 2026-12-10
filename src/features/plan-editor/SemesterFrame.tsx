import type { ReactNode, Ref } from "react";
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
  /** The course list (<ul>) and any dialogs. */
  children: ReactNode;
}) {
  return (
    <section
      ref={sectionRef}
      aria-label={label}
      className={cn(
        "flex min-h-40 min-w-0 flex-col rounded-card border bg-sunken/60 p-2 transition-colors",
        state === "over" ? "border-accent bg-accent-soft/60" : state === "selected" ? "border-accent" : "border-transparent",
      )}
    >
      <header className="mb-2 flex items-center gap-2 px-1">
        <h3>{heading}</h3>
        {kindLabel && (
          <span className="rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-medium text-accent" title={`${label}: ${kindLabel}`}>
            {kindLabel}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-micro text-text-secondary">
          {badge}
          {credits} cr
        </span>
        {menu}
      </header>
      {children}
    </section>
  );
}
