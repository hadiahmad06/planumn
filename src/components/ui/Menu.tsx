"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { cn } from "./cn";

/** Dropdown menu: <Menu trigger={<button/>}><MenuItem onSelect={...}>Label</MenuItem></Menu> */
export function Menu({ trigger, children, align = "end", onCloseAutoFocus }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end"; onCloseAutoFocus?: (e: Event) => void }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onCloseAutoFocus={onCloseAutoFocus}
          className="z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-card border border-border bg-surface p-1 shadow-overlay"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({ children, onSelect, danger, disabled, ariaLabel }: { children: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean; ariaLabel?: string }) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      aria-label={ariaLabel}
      className={cn(
        "cursor-default rounded-row px-2 break-words py-1.5 text-body outline-none select-none data-[disabled]:opacity-40 data-[highlighted]:bg-sunken",
        danger ? "text-danger" : "text-text-primary",
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="my-1 h-px bg-border" />;
}

/** Same items as ContextMenu, opened by a trigger (used for tap menus on mobile). */
export function ActionMenu({ trigger, actions, align = "start" }: { trigger: ReactNode; actions: { label: string; run: () => void; danger?: boolean; separated?: boolean; ariaLabel?: string }[]; align?: "start" | "end" }) {
  return (
    <Menu trigger={trigger} align={align}>
      {actions.map((a) => (
        <div key={a.label}>
          {a.separated && <MenuSeparator />}
          <MenuItem onSelect={a.run} danger={a.danger} ariaLabel={a.ariaLabel}>
            {a.label}
          </MenuItem>
        </div>
      ))}
    </Menu>
  );
}
