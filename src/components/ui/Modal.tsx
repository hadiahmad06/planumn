"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useRef, type ReactNode, type RefObject } from "react";
/** Written by Michael's Codex. Shared focus-trapped modal. */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  initialFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
  /** Element to focus when the modal opens. Use this instead of `autoFocus`: React runs `autoFocus` before
   * onOpenAutoFocus, so the opener would be lost and focus would drop to <body> on close (#216). */
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  // Return focus to whatever opened the modal (Radix has no Dialog.Trigger to restore to). Captured in
  // onOpenAutoFocus, before Radix moves focus into the dialog. Hadi's Claude, 2026-12-08 (#174).
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[200] bg-text-primary/30" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            if (initialFocus?.current) {
              e.preventDefault();
              initialFocus.current.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            const el = opener.current;
            if (el?.isConnected && el !== document.body) {
              e.preventDefault();
              // Radix calls this on a timer after the dialog unmounts. If the student (or a fast script) has
              // already focused something else by then, leave it there: yanking focus back would drop their
              // keystrokes (the share-link e2e flake, #255). Focus is on <body> when nothing took it.
              const active = document.activeElement;
              if (!active || active === document.body) el.focus();
            }
          }}
          className="fixed left-1/2 top-1/2 z-[201] max-h-[90dvh] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-modal border border-border bg-surface p-6 shadow-overlay">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-xl font-semibold">
              {title}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close dialog"
              className="hit-area inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-row text-xl leading-none hover:bg-sunken focus-visible:outline-2 focus-visible:outline-accent"
            >
              ×
            </Dialog.Close>
          </div>
          <Dialog.Description className="mb-5 mt-2 text-sm text-text-secondary">
            {description}
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
