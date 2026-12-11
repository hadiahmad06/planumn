"use client";
import { create } from "zustand";
/** Written by Michael's Codex. */
export const useSaveState = create<{
  status: "idle" | "pending" | "saving" | "saved" | "error" | "conflict";
  savedAt: string | null;
  local: boolean;
  /** The plan was just reloaded from storage because another tab changed it. */
  updatedElsewhere: boolean;
  /** Why saving is paused (status "conflict"): another tab changed, or deleted, the open plan. */
  conflictKind: "changed" | "deleted" | null;
  error: string | null;
  retry: () => void;
}>(() => ({
  status: "idle",
  savedAt: null,
  local: true,
  updatedElsewhere: false,
  conflictKind: null,
  error: null,
  retry: () => {},
}));
