"use client";

import * as RCM from "@radix-ui/react-context-menu";
import { useRef, type ReactNode } from "react";
import { cn } from "./cn";
import { focusableAt, rememberContextOpener } from "./returnFocus";

export interface MenuAction {
  label: string;
  run: () => void;
  danger?: boolean;
  separated?: boolean;
  ariaLabel?: string;
}

/** Right-click menu around `children`. */
export function ContextMenu({ actions, children }: { actions: MenuAction[]; children: ReactNode }) {
  const pending = useRef<HTMLElement | null>(null);
  return (
    // Dialogs and previews opened from an item return focus to the element the menu was opened on (right-click or
    // Shift+F10: the contextmenu target; touch long press: the pointerdown target). Read on open; `focusReturnTarget` only uses it for focus inside a menu, and only while connected.
    <RCM.Root
      modal={false}
      onOpenChange={(open) => {
        if (!open) return; // kept after close: a dialog opened by the item captures its opener a tick later
        rememberContextOpener(pending.current ?? focusableAt(document.activeElement));
        pending.current = null;
      }}
    >
      <RCM.Trigger
        asChild
        onContextMenu={(e) => void (pending.current = focusableAt(e.target))}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse") pending.current = focusableAt(e.target);
        }}
      >
        {children}
      </RCM.Trigger>
      <RCM.Portal>
        <RCM.Content className="z-50 min-w-48 max-w-[calc(100vw-2rem)] rounded-card border border-border bg-surface p-1 shadow-overlay">
          {actions.map((a) => (
            <div key={a.label}>
              {a.separated && <RCM.Separator className="my-1 h-px bg-border" />}
              <RCM.Item
                onSelect={a.run}
                aria-label={a.ariaLabel}
                className={cn(
                  "cursor-default break-words rounded-row px-2 py-1.5 text-body outline-none select-none data-[highlighted]:bg-sunken",
                  a.danger ? "text-danger" : "text-text-primary",
                )}
              >
                {a.label}
              </RCM.Item>
            </div>
          ))}
        </RCM.Content>
      </RCM.Portal>
    </RCM.Root>
  );
}
