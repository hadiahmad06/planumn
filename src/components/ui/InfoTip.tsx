"use client";

import * as Popover from "@radix-ui/react-popover";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";

/**
 * Hit area for a small trigger below 24px (WCAG 2.5.8): below `lg` a transparent ::before extends the
 * tap area 8px each way without moving anything. Same trick as the card warning (`CourseCard`).
 */
export const TIP_HIT = "max-lg:relative max-lg:before:absolute max-lg:before:-inset-2 max-lg:before:content-['']";

/**
 * A toggletip: a small info/warning trigger whose text opens on hover (mouse), on tap/click (touch
 * and mouse: stays open until tapped again, Escape, or a tap outside) and on keyboard focus. Replaces
 * hover-only `title=` tooltips, which never show on touch screens (L16, Hadi's Claude, 2026-12-07).
 *
 * The trigger is a `<button>`, so don't nest it inside another button. Without `label`, the trigger's
 * accessible name is its visible `children` plus `content`; with `label`, `label` alone.
 */
export function InfoTip({
  content,
  label,
  children,
  className,
}: {
  content: string;
  /** Screen-reader name for the trigger; omit to read `children` and then `content`. */
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);

  const set = (next: boolean, pin = false) => {
    clearTimeout(leaveTimer.current);
    pinned.current = next && pin;
    setOpen(next);
  };
  const hoverIn = (e: { pointerType: string }) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(leaveTimer.current);
    setOpen(true);
  };
  const hoverOut = (e: { pointerType: string }) => {
    if (e.pointerType !== "mouse" || pinned.current) return;
    leaveTimer.current = setTimeout(() => setOpen(false), 120);
  };
  // Cards and rows around a tip listen for pointer/keyboard/click (drag, select, toggle): keep them out of it.
  const isolate = {
    onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation(),
    onKeyDown: (e: { stopPropagation(): void }) => e.stopPropagation(),
    onClick: (e: { stopPropagation(): void }) => e.stopPropagation(),
  };

  return (
    <Popover.Root open={open} onOpenChange={(next) => set(next)}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          data-info-tip=""
          {...isolate}
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault(); // we toggle ourselves, not Radix
            // A hover-opened tip becomes pinned by a click; otherwise a click toggles.
            if (open && !pinned.current) set(true, true);
            else set(!open, !open);
          }}
          onPointerEnter={hoverIn}
          onPointerLeave={hoverOut}
          onFocus={(e) => {
            if (e.currentTarget.matches(":focus-visible")) set(true);
          }}
          onBlur={() => {
            if (!pinned.current) set(false);
          }}
          className={cn(
            "relative cursor-help rounded-full focus-visible:outline-2 focus-visible:outline-accent",
            className,
          )}
        >
          {children}
          {label === undefined && <span className="sr-only">. {content}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          role="status"
          side="top"
          align="center"
          sideOffset={6}
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()} // a toggletip keeps focus on its trigger
          onCloseAutoFocus={(e) => e.preventDefault()}
          onPointerEnter={hoverIn}
          onPointerLeave={hoverOut}
          {...isolate}
          className="z-50 max-w-72 rounded-card border border-border bg-surface px-2.5 py-1.5 text-micro leading-snug font-normal whitespace-pre-line text-text-primary shadow-overlay"
        >
          {content}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
