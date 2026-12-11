"use client";
import { create } from "zustand";

/**
 * Hadi's Claude, 2026-12-11. One polite live region for backup progress and results. It lives in the root
 * layout, so a message set just before the editor navigates to the account copy is still announced.
 */
const useAnnouncement = create<{ text: string; n: number }>(() => ({ text: "", n: 0 }));
export function announceBackup(text: string) {
  useAnnouncement.setState((s) => ({ text, n: s.n + 1 }));
}
export function BackupAnnouncer() {
  const text = useAnnouncement((s) => s.text);
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="backup-announcer">
      {text}
    </div>
  );
}
